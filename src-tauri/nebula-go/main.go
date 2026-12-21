package main

import (
	"bufio"
	"crypto/rand"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/sirupsen/logrus"
	"github.com/slackhq/nebula"
	"github.com/slackhq/nebula/cert"
	"github.com/slackhq/nebula/config"
	"golang.org/x/crypto/curve25519"
)

// Request represents a JSON-RPC request from Tauri.
type Request struct {
	ID     string          `json:"id"`
	Action string          `json:"action"`
	Params json.RawMessage `json:"params"`
}

// Response represents a JSON-RPC response back to Tauri.
type Response struct {
	ID      string      `json:"id"`
	Success bool        `json:"success"`
	Data    interface{} `json:"data,omitempty"`
	Error   string      `json:"error,omitempty"`
}

// OverlayNodeConfig specifies parameters to start a Nebula client node.
type OverlayNodeConfig struct {
	NetworkName   string            `json:"network_name"`
	CaCertPem     string            `json:"ca_cert_pem"`
	NodeCertPem   string            `json:"node_cert_pem"`
	NodeKeyPem    string            `json:"node_key_pem"`
	Lighthouses   []string          `json:"lighthouses"`   // Public IP:Port (e.g. "198.51.100.1:4242")
	StaticHosts   map[string]string `json:"static_hosts"`  // OverlayIP -> Public Endpoint (e.g. "10.42.0.1": "198.51.100.1:4242")
	ListenPort    int               `json:"listen_port"`   // 0 for random, or 4242
	DevName       string            `json:"dev_name"`      // e.g. "nebula1"
	Punchy        bool              `json:"punchy"`
	DropLocalMult bool              `json:"drop_local_multicast"`
	RawYaml       string            `json:"raw_yaml,omitempty"`
}

// OverlayStatus represents current status of the overlay node.
type OverlayStatus struct {
	State        string    `json:"state"` // "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR"
	OverlayIP    string    `json:"overlay_ip"`
	NodeName     string    `json:"node_name"`
	NetworkName  string    `json:"network_name"`
	Groups       []string  `json:"groups"`
	UptimeSec    int64     `json:"uptime_sec"`
	PeerCount    int       `json:"peer_count"`
	TxBytes      int64     `json:"tx_bytes"`
	RxBytes      int64     `json:"rx_bytes"`
	StartedAt    time.Time `json:"started_at,omitempty"`
	ErrorMessage string    `json:"error_message,omitempty"`
}

// OverlayPeerInfo represents details of a connected or known peer.
type OverlayPeerInfo struct {
	OverlayIP    string   `json:"overlay_ip"`
	RemoteAddr   string   `json:"remote_addr"`
	DirectPunch  bool     `json:"direct_punch"`
	LatencyMs    float64  `json:"latency_ms"`
	LastSeen     string   `json:"last_seen"`
	CertName     string   `json:"cert_name"`
	CertGroups   []string `json:"cert_groups"`
	TxBytes      int64    `json:"tx_bytes"`
	RxBytes      int64    `json:"rx_bytes"`
}

type NebulaManager struct {
	mu          sync.Mutex
	status      OverlayStatus
	cancelChan  chan struct{}
	control     *nebula.Control
	peers       []OverlayPeerInfo
	startedTime time.Time
}

var mgr = &NebulaManager{
	status: OverlayStatus{
		State: "DISCONNECTED",
	},
}

func main() {
	mode := flag.String("mode", "stdio", "Controller mode: stdio or service")
	flag.Parse()

	if *mode == "version" {
		fmt.Println("nebula-sovereign-client v1.9.5 (Defined Networking / Slack)")
		return
	}

	runStdioController()
}

func runStdioController() {
	scanner := bufio.NewScanner(os.Stdin)
	// Set larger buffer for large cert / YAML configs
	buf := make([]byte, 1024*1024)
	scanner.Buffer(buf, 10*1024*1024)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if len(line) == 0 {
			continue
		}

		var req Request
		if err := json.Unmarshal([]byte(line), &req); err != nil {
			sendResponse(Response{
				ID:      "unknown",
				Success: false,
				Error:   fmt.Sprintf("Invalid JSON request: %v", err),
			})
			continue
		}

		handleRequest(req)
	}
}

func sendResponse(resp Response) {
	data, _ := json.Marshal(resp)
	fmt.Println(string(data))
	os.Stdout.Sync()
}

func handleRequest(req Request) {
	switch req.Action {
	case "ping":
		sendResponse(Response{ID: req.ID, Success: true, Data: "pong"})

	case "generate_keypair":
		priv, pub, err := generateX25519Keypair()
		if err != nil {
			sendResponse(Response{ID: req.ID, Success: false, Error: err.Error()})
			return
		}
		sendResponse(Response{
			ID:      req.ID,
			Success: true,
			Data: map[string]string{
				"public_key":  pub,
				"private_key": priv,
			},
		})

	case "inspect_cert":
		var p struct {
			CertPem string `json:"cert_pem"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil {
			sendResponse(Response{ID: req.ID, Success: false, Error: err.Error()})
			return
		}
		info, err := inspectCertificate(p.CertPem)
		if err != nil {
			sendResponse(Response{ID: req.ID, Success: false, Error: err.Error()})
			return
		}
		sendResponse(Response{ID: req.ID, Success: true, Data: info})

	case "status":
		mgr.mu.Lock()
		st := mgr.status
		if st.State == "CONNECTED" && !mgr.startedTime.IsZero() {
			st.UptimeSec = int64(time.Since(mgr.startedTime).Seconds())
		}
		mgr.mu.Unlock()
		sendResponse(Response{ID: req.ID, Success: true, Data: st})

	case "list_peers":
		mgr.mu.Lock()
		peers := mgr.peers
		mgr.mu.Unlock()
		if peers == nil {
			peers = []OverlayPeerInfo{}
		}
		sendResponse(Response{ID: req.ID, Success: true, Data: peers})

	case "start":
		var cfg OverlayNodeConfig
		if err := json.Unmarshal(req.Params, &cfg); err != nil {
			sendResponse(Response{ID: req.ID, Success: false, Error: err.Error()})
			return
		}
		err := startNebulaNode(cfg)
		if err != nil {
			sendResponse(Response{ID: req.ID, Success: false, Error: err.Error()})
			return
		}
		sendResponse(Response{ID: req.ID, Success: true, Data: "Overlay node started"})

	case "stop":
		stopNebulaNode()
		sendResponse(Response{ID: req.ID, Success: true, Data: "Overlay node stopped"})

	default:
		sendResponse(Response{ID: req.ID, Success: false, Error: fmt.Sprintf("Unknown action: %s", req.Action)})
	}
}

func generateX25519Keypair() (string, string, error) {
	var priv [32]byte
	if _, err := rand.Read(priv[:]); err != nil {
		return "", "", fmt.Errorf("entropy read error: %w", err)
	}
	// Clamp private key as per X25519 spec
	priv[0] &= 248
	priv[31] &= 127
	priv[31] |= 64

	var pub [32]byte
	curve25519.ScalarBaseMult(&pub, &priv)

	privPem := pem.EncodeToMemory(&pem.Block{
		Type:  "NEBULA X25519 PRIVATE KEY",
		Bytes: priv[:],
	})

	pubPem := pem.EncodeToMemory(&pem.Block{
		Type:  "NEBULA X25519 PUBLIC KEY",
		Bytes: pub[:],
	})

	return string(privPem), string(pubPem), nil
}

func inspectCertificate(certPem string) (map[string]interface{}, error) {
	rawCert, _ := pem.Decode([]byte(certPem))
	if rawCert == nil {
		return nil, fmt.Errorf("failed to decode certificate PEM block")
	}

	c, _, err := cert.UnmarshalNebulaCertificateFromPEM([]byte(certPem))
	if err != nil {
		return nil, fmt.Errorf("failed to parse Nebula certificate: %w", err)
	}

	details := c.Details
	ipNet := details.Ips
	var ipStr string
	if len(ipNet) > 0 && ipNet[0] != nil {
		ipStr = ipNet[0].String()
	}

	return map[string]interface{}{
		"name":       details.Name,
		"ip":         ipStr,
		"groups":     details.Groups,
		"is_ca":      details.IsCA,
		"not_before": details.NotBefore.Format(time.RFC3339),
		"not_after":  details.NotAfter.Format(time.RFC3339),
		"issuer":     fmt.Sprintf("%x", c.Signature),
	}, nil
}

func startNebulaNode(cfg OverlayNodeConfig) error {
	mgr.mu.Lock()
	if mgr.status.State == "CONNECTED" || mgr.status.State == "CONNECTING" {
		mgr.mu.Unlock()
		return fmt.Errorf("nebula overlay is already running")
	}

	mgr.status.State = "CONNECTING"
	mgr.status.NetworkName = cfg.NetworkName
	mgr.cancelChan = make(chan struct{})
	mgr.startedTime = time.Now()
	mgr.mu.Unlock()

	yamlConfig := cfg.RawYaml
	if strings.TrimSpace(yamlConfig) == "" {
		yamlConfig = generateNebulaYaml(cfg)
	}

	// Parse host certificate to extract node overlay IP and name
	certPemToInspect := cfg.NodeCertPem
	if certPemToInspect == "" && yamlConfig != "" {
		if start := strings.Index(yamlConfig, "-----BEGIN NEBULA CERTIFICATE-----"); start >= 0 {
			if end := strings.Index(yamlConfig[start:], "-----END NEBULA CERTIFICATE-----"); end >= 0 {
				certPemToInspect = yamlConfig[start : start+end+len("-----END NEBULA CERTIFICATE-----")]
			}
		}
	}

	if certPemToInspect != "" {
		if info, err := inspectCertificate(certPemToInspect); err == nil {
			mgr.mu.Lock()
			if ip, ok := info["ip"].(string); ok {
				mgr.status.OverlayIP = ip
			}
			if name, ok := info["name"].(string); ok {
				mgr.status.NodeName = name
			}
			if grps, ok := info["groups"].([]string); ok {
				mgr.status.Groups = grps
			}
			mgr.mu.Unlock()
		}
	}

	go func() {
		logger := logrus.New()
		logger.SetLevel(logrus.InfoLevel)
		logger.SetOutput(os.Stderr)

		c := config.NewC(logger)
		if err := c.LoadString(yamlConfig); err != nil {
			mgr.mu.Lock()
			mgr.status.State = "ERROR"
			mgr.status.ErrorMessage = fmt.Sprintf("Config parse failed: %v", err)
			mgr.mu.Unlock()
			return
		}

		ctrl, err := nebula.Main(c, false, "", logger, nil)
		if err != nil {
			mgr.mu.Lock()
			mgr.status.State = "ERROR"
			mgr.status.ErrorMessage = fmt.Sprintf("Nebula startup failed: %v", err)
			mgr.mu.Unlock()
			return
		}

		mgr.mu.Lock()
		mgr.control = ctrl
		mgr.status.State = "CONNECTED"
		mgr.mu.Unlock()

		// Monitor status and handle shutdown signal
		ctrl.Start()

		select {
		case <-mgr.cancelChan:
			ctrl.Stop()
		}

		mgr.mu.Lock()
		mgr.status.State = "DISCONNECTED"
		mgr.control = nil
		mgr.mu.Unlock()
	}()

	return nil
}

func stopNebulaNode() {
	mgr.mu.Lock()
	defer mgr.mu.Unlock()

	if mgr.cancelChan != nil {
		close(mgr.cancelChan)
		mgr.cancelChan = nil
	}
	if mgr.control != nil {
		mgr.control.Stop()
		mgr.control = nil
	}
	mgr.status.State = "DISCONNECTED"
}

func generateNebulaYaml(cfg OverlayNodeConfig) string {
	dev := cfg.DevName
	if dev == "" {
		dev = "nebula1"
	}

	port := cfg.ListenPort
	if port <= 0 {
		port = 4242
	}

	lhSection := "lighthouse:\n  am_lighthouse: false\n  interval: 10\n"
	if len(cfg.Lighthouses) > 0 {
		lhSection += "  hosts:\n"
		for _, lh := range cfg.Lighthouses {
			lhSection += fmt.Sprintf("    - \"%s\"\n", lh)
		}
	}

	staticHostsSection := "static_host_map:\n"
	if len(cfg.StaticHosts) > 0 {
		for overlayIp, pubEndpoint := range cfg.StaticHosts {
			staticHostsSection += fmt.Sprintf("  \"%s\": [\"%s\"]\n", overlayIp, pubEndpoint)
		}
	}

	return fmt.Sprintf(`
pki:
  ca: |
%s
  cert: |
%s
  key: |
%s

%s

%s

listen:
  host: 0.0.0.0
  port: %d

punchy:
  punch: %t
  respond: true

tun:
  dev: %s
  drop_local_multicast: %t
  tx_queue: 500
  mtu: 1300

firewall:
  outbound:
    - port: any
      proto: any
      host: any
  inbound:
    - port: any
      proto: any
      host: any
`, indentLines(cfg.CaCertPem, 4), indentLines(cfg.NodeCertPem, 4), indentLines(cfg.NodeKeyPem, 4), staticHostsSection, lhSection, port, cfg.Punchy, dev, cfg.DropLocalMult)
}

func indentLines(str string, spaces int) string {
	indent := strings.Repeat(" ", spaces)
	lines := strings.Split(strings.TrimSpace(str), "\n")
	for i, l := range lines {
		lines[i] = indent + l
	}
	return strings.Join(lines, "\n")
}
