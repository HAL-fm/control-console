/**
 * Sovereign Nebula Overlay Mesh UI View for Mesh Browser.
 * Provides a high-fidelity visual dashboard for the in-browser compiled Nebula client:
 * - Live connection status, overlay IP, uptime, and traffic meters.
 * - Peer topology matrix with NAT hole punch telemetry.
 * - Certificate inspection and verification.
 * - Instant X25519 keypair generation using the compiled Go engine.
 * - Persistent configuration management.
 */

import { nebulaOverlayClient, OverlayNodeConfig, OverlayStatus, OverlayPeerInfo, NebulaKeypair } from './nebula-client';
import { nebulaCommander, CommanderNetwork, CommanderNode } from './nebula-commander';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderNebulaOverlayView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'nebula-overlay-shell';
  container.style.cssText = `
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    background: #090d14;
    color: #e6edf3;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Inter", sans-serif;
    overflow-y: auto;
    box-sizing: border-box;
  `;

  let currentStatus: OverlayStatus = {
    state: 'DISCONNECTED',
    overlay_ip: '',
    node_name: '',
    network_name: '',
    groups: [],
    uptime_sec: 0,
    peer_count: 0,
    tx_bytes: 0,
    rx_bytes: 0,
  };

  let peersList: OverlayPeerInfo[] = [];
  let generatedKeypair: NebulaKeypair | null = null;
  let activeTab: 'status' | 'peers' | 'commander' | 'config' | 'keygen' = 'status';

  let commanderHealth: { status: string; name?: string; version?: string } | null = null;
  let commanderNetworks: CommanderNetwork[] = [];
  let commanderNodes: CommanderNode[] = [];
  let commanderUser: any = null;
  let commanderMessage: { type: 'success' | 'error' | 'info'; text: string } | null = null;

  function render() {
    const isConnected = currentStatus.state === 'CONNECTED';
    const isConnecting = currentStatus.state === 'CONNECTING';

    const statusBadgeColor = isConnected
      ? '#2ea043'
      : isConnecting
      ? '#d29922'
      : currentStatus.state === 'ERROR'
      ? '#f85149'
      : '#8b949e';

    const statusGlow = isConnected
      ? '0 0 14px rgba(46, 160, 67, 0.45)'
      : isConnecting
      ? '0 0 14px rgba(210, 153, 34, 0.45)'
      : 'none';

    container.innerHTML = `
      <div style="padding: 24px 32px 16px 32px; border-bottom: 1px solid #1e2638; background: linear-gradient(180deg, #0e1524 0%, #090d14 100%);">
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px;">
          <div>
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-size: 1.5rem;">🌌</span>
              <h1 style="margin: 0; font-size: 1.45rem; font-weight: 700; color: #f0f6fc; letter-spacing: -0.02em;">
                Nebula Sovereign Overlay Mesh
              </h1>
              <span style="font-size: 0.72rem; padding: 3px 8px; border-radius: 999px; background: rgba(56, 139, 253, 0.15); color: #58a6ff; border: 1px solid rgba(56, 139, 253, 0.3); font-weight: 600;">
                Go Substrate v1.9.5
              </span>
            </div>
            <p style="margin: 6px 0 0 0; font-size: 0.84rem; color: #8b949e;">
              Compiled directly into the browser runtime. Authenticated, peer-to-peer Noise encryption with zero dependency on central cloud relays.
            </p>
          </div>

          <!-- Quick Actions & Status Pill -->
          <div style="display: flex; align-items: center; gap: 12px;">
            <div style="display: flex; align-items: center; gap: 8px; padding: 6px 14px; background: #131a29; border: 1px solid #243048; border-radius: 8px; box-shadow: ${statusGlow};">
              <span style="width: 10px; height: 10px; border-radius: 50%; background: ${statusBadgeColor}; display: inline-block;"></span>
              <span style="font-size: 0.82rem; font-weight: 700; color: #f0f6fc;">${currentStatus.state}</span>
              ${currentStatus.overlay_ip ? `<span style="font-family: monospace; font-size: 0.82rem; color: #58a6ff; margin-left: 4px;">(${currentStatus.overlay_ip})</span>` : ''}
            </div>

            ${
              isConnected
                ? `<button id="btnNebulaStop" style="padding: 8px 16px; border-radius: 6px; background: #da3633; color: white; border: none; font-size: 0.84rem; font-weight: 600; cursor: pointer; transition: background 0.2s;">Disconnect</button>`
                : `<button id="btnNebulaStart" style="padding: 8px 18px; border-radius: 6px; background: #238636; color: white; border: none; font-size: 0.84rem; font-weight: 600; cursor: pointer; transition: background 0.2s;">Connect Overlay</button>`
            }
          </div>
        </div>

        <!-- Navigation Sub-tabs -->
        <div style="display: flex; gap: 8px; margin-top: 20px; border-bottom: 1px solid #243048;">
          <button class="nebula-tab-btn ${activeTab === 'status' ? 'active' : ''}" data-tab="status" style="padding: 8px 16px; background: transparent; border: none; border-bottom: 2px solid ${activeTab === 'status' ? '#58a6ff' : 'transparent'}; color: ${activeTab === 'status' ? '#f0f6fc' : '#8b949e'}; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
            📊 Live Telemetry
          </button>
          <button class="nebula-tab-btn ${activeTab === 'peers' ? 'active' : ''}" data-tab="peers" style="padding: 8px 16px; background: transparent; border: none; border-bottom: 2px solid ${activeTab === 'peers' ? '#58a6ff' : 'transparent'}; color: ${activeTab === 'peers' ? '#f0f6fc' : '#8b949e'}; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
            🌐 Connected Peers (${peersList.length})
          </button>
          <button class="nebula-tab-btn ${activeTab === 'commander' ? 'active' : ''}" data-tab="commander" style="padding: 8px 16px; background: transparent; border: none; border-bottom: 2px solid ${activeTab === 'commander' ? '#58a6ff' : 'transparent'}; color: ${activeTab === 'commander' ? '#f0f6fc' : '#8b949e'}; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
            🎖️ Nebula Commander
          </button>
          <button class="nebula-tab-btn ${activeTab === 'config' ? 'active' : ''}" data-tab="config" style="padding: 8px 16px; background: transparent; border: none; border-bottom: 2px solid ${activeTab === 'config' ? '#58a6ff' : 'transparent'}; color: ${activeTab === 'config' ? '#f0f6fc' : '#8b949e'}; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
            ⚙️ Node Configuration
          </button>
          <button class="nebula-tab-btn ${activeTab === 'keygen' ? 'active' : ''}" data-tab="keygen" style="padding: 8px 16px; background: transparent; border: none; border-bottom: 2px solid ${activeTab === 'keygen' ? '#58a6ff' : 'transparent'}; color: ${activeTab === 'keygen' ? '#f0f6fc' : '#8b949e'}; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
            🔑 Keypair Generator
          </button>
        </div>
      </div>

      <!-- Tab Content Area -->
      <div style="padding: 24px 32px; flex: 1;">
        ${renderActiveTab()}
      </div>
    `;

    attachEventListeners();
  }

  function renderActiveTab(): string {
    switch (activeTab) {
      case 'status':
        return renderStatusSection();
      case 'peers':
        return renderPeersSection();
      case 'commander':
        return renderCommanderSection();
      case 'config':
        return renderConfigSection();
      case 'keygen':
        return renderKeygenSection();
    }
  }

  function renderStatusSection(): string {
    const txKb = (currentStatus.tx_bytes / 1024).toFixed(1);
    const rxKb = (currentStatus.rx_bytes / 1024).toFixed(1);

    return `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin-bottom: 24px;">
        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 18px;">
          <div style="font-size: 0.76rem; font-weight: 600; text-transform: uppercase; color: #8b949e; letter-spacing: 0.05em;">Assigned Mesh IP</div>
          <div style="font-size: 1.4rem; font-weight: 700; color: #58a6ff; font-family: monospace; margin-top: 6px;">
            ${currentStatus.overlay_ip || 'None'}
          </div>
          <div style="font-size: 0.78rem; color: #8b949e; margin-top: 4px;">Subnet 255.255.0.0 / TUN nebula1</div>
        </div>

        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 18px;">
          <div style="font-size: 0.76rem; font-weight: 600; text-transform: uppercase; color: #8b949e; letter-spacing: 0.05em;">Mesh Node Name</div>
          <div style="font-size: 1.4rem; font-weight: 700; color: #f0f6fc; margin-top: 6px;">
            ${currentStatus.node_name || 'browser-client'}
          </div>
          <div style="font-size: 0.78rem; color: #8b949e; margin-top: 4px;">Network: ${currentStatus.network_name || 'unassigned'}</div>
        </div>

        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 18px;">
          <div style="font-size: 0.76rem; font-weight: 600; text-transform: uppercase; color: #8b949e; letter-spacing: 0.05em;">Security Groups</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
            ${
              currentStatus.groups && currentStatus.groups.length > 0
                ? currentStatus.groups.map(g => `<span style="padding: 2px 8px; border-radius: 4px; background: rgba(56, 139, 253, 0.15); color: #58a6ff; font-size: 0.75rem; font-weight: 600;">${escapeHtml(g)}</span>`).join('')
                : '<span style="color: #6e7681; font-size: 0.82rem;">None assigned</span>'
            }
          </div>
          <div style="font-size: 0.78rem; color: #8b949e; margin-top: 6px;">Enforced by packet firewall</div>
        </div>

        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 18px;">
          <div style="font-size: 0.76rem; font-weight: 600; text-transform: uppercase; color: #8b949e; letter-spacing: 0.05em;">Uptime & Traffic</div>
          <div style="font-size: 1.4rem; font-weight: 700; color: #f0f6fc; margin-top: 6px;">
            ${currentStatus.uptime_sec}s
          </div>
          <div style="font-size: 0.78rem; color: #8b949e; margin-top: 4px;">Tx: ${txKb} KB | Rx: ${rxKb} KB</div>
        </div>
      </div>

      ${
        currentStatus.error_message
          ? `
          <div style="padding: 14px 18px; border-radius: 8px; background: rgba(248, 81, 73, 0.1); border: 1px solid rgba(248, 81, 73, 0.3); color: #f85149; font-size: 0.85rem; margin-bottom: 24px; display: flex; align-items: center; gap: 10px;">
            <span>⚠️</span>
            <span>${escapeHtml(currentStatus.error_message)}</span>
          </div>
          `
          : ''
      }

      <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 22px;">
        <h3 style="margin: 0 0 14px 0; font-size: 1.05rem; font-weight: 600; color: #f0f6fc; display: flex; align-items: center; gap: 8px;">
          <span>🛡️</span> Cryptographic Architecture & Peer Routing
        </h3>
        <p style="font-size: 0.85rem; color: #8b949e; line-height: 1.5; margin: 0 0 16px 0;">
          Nebula establishes point-to-point encrypted tunnels directly between peers using Curve25519 (Diffie-Hellman) and ChaCha20-Poly1305. 
          When traffic is sent to an overlay IP, your browser uses local UDP hole punching to establish direct lines of communication without proxying through third-party servers.
        </p>

        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <button id="btnQuickGenKey" style="padding: 8px 16px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
            🔑 Generate New X25519 Keypair
          </button>
          <button id="btnGoToConfig" style="padding: 8px 16px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
            📝 Edit Mesh Certificates
          </button>
          <button id="btnRefreshStatus" style="padding: 8px 16px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
            🔄 Refresh Status
          </button>
        </div>
      </div>
    `;
  }

  function renderPeersSection(): string {
    return `
      <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; overflow: hidden;">
        <div style="padding: 16px 20px; border-bottom: 1px solid #1e293b; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <h3 style="margin: 0; font-size: 1.05rem; font-weight: 600; color: #f0f6fc;">Discovered Overlay Mesh Peers</h3>
            <p style="margin: 4px 0 0 0; font-size: 0.8rem; color: #8b949e;">Direct UDP hole punched links and lighthouse relayed sessions</p>
          </div>
          <button id="btnRefreshPeers" style="padding: 6px 14px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.8rem; font-weight: 600; cursor: pointer;">
            🔄 Poll Peers
          </button>
        </div>

        ${
          peersList.length === 0
            ? `
            <div style="padding: 40px; text-align: center; color: #8b949e;">
              <div style="font-size: 2rem; margin-bottom: 8px;">🛰️</div>
              <div style="font-size: 0.95rem; font-weight: 600; color: #f0f6fc;">No active overlay peers connected</div>
              <div style="font-size: 0.82rem; margin-top: 4px;">Once your node is connected to a Nebula Lighthouse, peers will appear here automatically.</div>
            </div>
            `
            : `
            <table style="width: 100%; border-collapse: collapse; font-size: 0.84rem; text-align: left;">
              <thead>
                <tr style="background: #0d131f; color: #8b949e; border-bottom: 1px solid #1e293b;">
                  <th style="padding: 12px 16px;">Overlay IP</th>
                  <th style="padding: 12px 16px;">Node Name</th>
                  <th style="padding: 12px 16px;">Remote Endpoint</th>
                  <th style="padding: 12px 16px;">Transport</th>
                  <th style="padding: 12px 16px;">Latency</th>
                  <th style="padding: 12px 16px;">Groups</th>
                </tr>
              </thead>
              <tbody>
                ${peersList.map(p => `
                  <tr style="border-bottom: 1px solid #161f30;">
                    <td style="padding: 12px 16px; font-family: monospace; color: #58a6ff; font-weight: 600;">${escapeHtml(p.overlay_ip)}</td>
                    <td style="padding: 12px 16px; color: #f0f6fc;">${escapeHtml(p.cert_name)}</td>
                    <td style="padding: 12px 16px; font-family: monospace; color: #8b949e;">${escapeHtml(p.remote_addr)}</td>
                    <td style="padding: 12px 16px;">
                      <span style="padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 600; background: ${p.direct_punch ? 'rgba(46, 160, 67, 0.15)' : 'rgba(210, 153, 34, 0.15)'}; color: ${p.direct_punch ? '#3fb950' : '#d29922'};">
                        ${p.direct_punch ? 'PUNCHED (DIRECT)' : 'RELAYED'}
                      </span>
                    </td>
                    <td style="padding: 12px 16px; color: #8b949e;">${p.latency_ms.toFixed(1)} ms</td>
                    <td style="padding: 12px 16px;">
                      ${p.cert_groups.map(g => `<span style="padding: 1px 6px; border-radius: 3px; background: #1c2538; color: #8b949e; font-size: 0.7rem; margin-right: 4px;">${escapeHtml(g)}</span>`).join('')}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            `
        }
      </div>
    `;
  }

  function renderCommanderSection(): string {
    const prof = nebulaCommander.getProfile();
    const serverUrl = prof.serverUrl || 'http://localhost:8080';
    const apiKey = prof.apiKey || '';
    const isEnrolled = !!(prof.deviceToken && prof.nodeId);

    const healthBadgeColor =
      commanderHealth?.status === 'healthy' || commanderHealth?.status === 'online'
        ? '#2ea043'
        : commanderHealth
        ? '#d29922'
        : '#8b949e';

    const healthText = commanderHealth
      ? `${commanderHealth.status.toUpperCase()} (${commanderHealth.name || 'Nebula Commander'}${commanderHealth.version ? ' v' + commanderHealth.version : ''})`
      : 'Not Connected';

    return `
      <div style="display: flex; flex-direction: column; gap: 20px;">
        <!-- Top Banner: Server URL & Health Probe -->
        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 20px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 16px;">
            <div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 1.3rem;">🎖️</span>
                <h3 style="margin: 0; font-size: 1.15rem; font-weight: 700; color: #f0f6fc;">Nebula Commander Integration</h3>
              </div>
              <p style="margin: 4px 0 0 0; font-size: 0.82rem; color: #8b949e;">
                Connect to an open-source Nebula Commander instance (https://nebulacommander.com) for automated node enrollment, network CA signing, and device configuration.
              </p>
            </div>

            <div style="display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: #0d131f; border: 1px solid #243048; border-radius: 6px;">
              <span style="width: 8px; height: 8px; border-radius: 50%; background: ${healthBadgeColor}; display: inline-block;"></span>
              <span style="font-size: 0.78rem; font-weight: 600; color: #f0f6fc;">${healthText}</span>
            </div>
          </div>

          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <input id="cmdServerUrl" type="text" value="${escapeHtml(serverUrl)}" placeholder="http://localhost:8080 or https://commander.homelab.lan" style="flex: 1; min-width: 280px; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-size: 0.84rem;" />
            <button id="btnCmdTestProbe" style="padding: 8px 16px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
              🔍 Test Connection
            </button>
          </div>
        </div>

        ${
          commanderMessage
            ? `
            <div style="padding: 12px 16px; border-radius: 8px; font-size: 0.84rem; display: flex; align-items: center; justify-content: space-between; ${
              commanderMessage.type === 'success'
                ? 'background: rgba(46, 160, 67, 0.15); border: 1px solid rgba(46, 160, 67, 0.4); color: #3fb950;'
                : commanderMessage.type === 'error'
                ? 'background: rgba(248, 81, 73, 0.15); border: 1px solid rgba(248, 81, 73, 0.4); color: #f85149;'
                : 'background: rgba(56, 139, 253, 0.15); border: 1px solid rgba(56, 139, 253, 0.4); color: #58a6ff;'
            }">
              <span>${escapeHtml(commanderMessage.text)}</span>
              <button id="btnDismissCmdMsg" style="background: none; border: none; color: inherit; font-size: 0.9rem; cursor: pointer; padding: 0 4px;">✕</button>
            </div>
            `
            : ''
        }

        <!-- Grid of 2 Integration Cards: Mode 1 (Enrollment Code) & Mode 2 (API Token) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 20px;">
          
          <!-- Card 1: Fast One-Time Enrollment Code -->
          <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 22px; display: flex; flex-direction: column;">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
              <span style="font-size: 1.2rem;">🚀</span>
              <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #f0f6fc;">Zero-Touch Device Enrollment</h4>
              <span style="font-size: 0.7rem; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: rgba(46, 160, 67, 0.2); color: #3fb950;">Recommended</span>
            </div>
            <p style="margin: 0 0 16px 0; font-size: 0.8rem; color: #8b949e; line-height: 1.4;">
              Redeem a single-use enrollment code generated from the Nebula Commander dashboard. Automatically configures full PKI certificates, routing, and heartbeats.
            </p>

            <form id="formCmdEnroll" style="display: flex; flex-direction: column; gap: 12px; margin-top: auto;">
              <div>
                <label style="display: block; font-size: 0.78rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">One-Time Enrollment Code</label>
                <input id="cmdEnrollCode" type="text" placeholder="e.g. 8f4a-2e91-bc73" required style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 9px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.88rem;" />
              </div>
              <button type="submit" id="btnSubmitEnroll" style="padding: 10px 16px; border-radius: 6px; background: #238636; color: white; border: none; font-size: 0.85rem; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px;">
                <span>⚡ Enroll & Launch Overlay</span>
              </button>
            </form>
          </div>

          <!-- Card 2: Control Plane API Token & Self-Signing -->
          <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 22px; display: flex; flex-direction: column;">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
              <span style="font-size: 1.2rem;">🔐</span>
              <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #f0f6fc;">Control Plane & Self-Signing</h4>
            </div>
            <p style="margin: 0 0 16px 0; font-size: 0.8rem; color: #8b949e; line-height: 1.4;">
              Authenticate with an API/JWT token to manage networks, browse member nodes, or request the Commander CA to sign a locally generated private key.
            </p>

            <div style="display: flex; flex-direction: column; gap: 12px;">
              <div>
                <label style="display: block; font-size: 0.78rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">API Token / JWT</label>
                <div style="display: flex; gap: 8px;">
                  <input id="cmdApiKey" type="password" value="${escapeHtml(apiKey)}" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." style="flex: 1; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.8rem;" />
                  <button id="btnCmdDevToken" type="button" title="Fetch standalone admin token (GET /api/auth/dev-token)" style="padding: 8px 12px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #58a6ff; font-size: 0.78rem; font-weight: 600; cursor: pointer; white-space: nowrap;">
                    Get Dev Token
                  </button>
                </div>
              </div>

              <div style="display: flex; gap: 8px;">
                <button id="btnCmdFetchNetworks" type="button" style="flex: 1; padding: 8px 14px; border-radius: 6px; background: #1f6feb; color: white; border: none; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
                  Authenticate & Fetch Networks
                </button>
              </div>

              ${
                commanderUser?.authenticated
                  ? `
                  <div style="padding: 8px 12px; background: #0d131f; border: 1px solid #243048; border-radius: 6px; font-size: 0.78rem; color: #8b949e;">
                    👤 Authenticated as: <strong style="color: #f0f6fc;">${escapeHtml(commanderUser.email || commanderUser.sub || 'admin')}</strong> (${commanderUser.system_role || commanderUser.role || 'user'})
                  </div>
                  `
                  : ''
              }
            </div>
          </div>
        </div>

        ${
          commanderNetworks.length > 0
            ? `
            <!-- Networks & Node Management Card -->
            <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 22px;">
              <h4 style="margin: 0 0 14px 0; font-size: 1rem; font-weight: 700; color: #f0f6fc;">Discovered Commander Networks (${commanderNetworks.length})</h4>
              
              <div style="display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin-bottom: 16px;">
                <label style="font-size: 0.82rem; font-weight: 600; color: #8b949e;">Select Network:</label>
                <select id="selCmdNetwork" style="background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 14px; color: #f0f6fc; font-size: 0.84rem;">
                  ${commanderNetworks.map(n => `<option value="${escapeHtml(n.id)}" ${n.id === prof.activeNetworkId ? 'selected' : ''}>${escapeHtml(n.name)} (${escapeHtml(n.subnet_cidr)})</option>`).join('')}
                </select>
                <button id="btnCmdLoadNodes" style="padding: 6px 14px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.8rem; font-weight: 600; cursor: pointer;">
                  Refresh Nodes
                </button>
              </div>

              <!-- Self-Signing Provisioning Form -->
              <div style="background: #0d131f; border: 1px solid #1e293b; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
                <div style="font-size: 0.84rem; font-weight: 700; color: #58a6ff; margin-bottom: 10px;">
                  Client-Side Keypair Self-Signing (POST /api/certificates/sign)
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 12px;">
                  <div>
                    <label style="display: block; font-size: 0.75rem; font-weight: 600; color: #8b949e; margin-bottom: 4px;">Node Hostname</label>
                    <input id="cmdSignNodeName" type="text" value="${escapeHtml(prof.hostname || 'mesh-browser')}" placeholder="browser-node" style="width: 100%; box-sizing: border-box; background: #111827; border: 1px solid #243048; border-radius: 5px; padding: 6px 10px; color: #f0f6fc; font-size: 0.8rem;" />
                  </div>
                  <div>
                    <label style="display: block; font-size: 0.75rem; font-weight: 600; color: #8b949e; margin-bottom: 4px;">Security Group</label>
                    <input id="cmdSignGroup" type="text" value="mesh-nodes" placeholder="mesh-nodes, agents" style="width: 100%; box-sizing: border-box; background: #111827; border: 1px solid #243048; border-radius: 5px; padding: 6px 10px; color: #f0f6fc; font-size: 0.8rem;" />
                  </div>
                  <div>
                    <label style="display: block; font-size: 0.75rem; font-weight: 600; color: #8b949e; margin-bottom: 4px;">Suggested Overlay IP (optional)</label>
                    <input id="cmdSignSuggestedIp" type="text" placeholder="e.g. 10.42.0.42" style="width: 100%; box-sizing: border-box; background: #111827; border: 1px solid #243048; border-radius: 5px; padding: 6px 10px; color: #f0f6fc; font-size: 0.8rem;" />
                  </div>
                </div>
                <button id="btnCmdExecuteSign" style="padding: 8px 18px; border-radius: 6px; background: #238636; color: white; border: none; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
                  🔑 Generate Local Key & Sign with Commander CA
                </button>
              </div>

              <!-- Network Nodes Table -->
              <h5 style="margin: 0 0 10px 0; font-size: 0.88rem; font-weight: 600; color: #8b949e;">Network Member Nodes (${commanderNodes.length})</h5>
              ${
                commanderNodes.length === 0
                  ? `<div style="color: #6e7681; font-size: 0.82rem;">No nodes found on this network.</div>`
                  : `
                  <table style="width: 100%; border-collapse: collapse; font-size: 0.82rem; text-align: left;">
                    <thead>
                      <tr style="background: #0d131f; color: #8b949e; border-bottom: 1px solid #1e293b;">
                        <th style="padding: 10px 14px;">Hostname</th>
                        <th style="padding: 10px 14px;">Overlay IP</th>
                        <th style="padding: 10px 14px;">Role / Groups</th>
                        <th style="padding: 10px 14px;">Status</th>
                        <th style="padding: 10px 14px;">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${commanderNodes.map(n => `
                        <tr style="border-bottom: 1px solid #161f30;">
                          <td style="padding: 10px 14px; font-weight: 600; color: #f0f6fc;">
                            ${escapeHtml(n.hostname)} ${n.is_lighthouse ? '<span style="font-size: 0.68rem; padding: 1px 5px; border-radius: 3px; background: #6e40c9; color: #e1d9ff;">LIGHTHOUSE</span>' : ''}
                          </td>
                          <td style="padding: 10px 14px; font-family: monospace; color: #58a6ff;">${escapeHtml(n.ip_address)}</td>
                          <td style="padding: 10px 14px; color: #8b949e;">${n.groups?.join(', ') || 'default'}</td>
                          <td style="padding: 10px 14px;">
                            <span style="padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 600; background: ${n.status === 'active' ? 'rgba(46, 160, 67, 0.15)' : 'rgba(139, 148, 158, 0.15)'}; color: ${n.status === 'active' ? '#3fb950' : '#8b949e'};">
                              ${escapeHtml(n.status || 'offline')}
                            </span>
                          </td>
                          <td style="padding: 10px 14px;">
                            <button class="btn-pull-node-cfg" data-node-id="${escapeHtml(n.id)}" style="padding: 4px 10px; border-radius: 4px; background: #1f293d; border: 1px solid #334155; color: #58a6ff; font-size: 0.75rem; font-weight: 600; cursor: pointer;">
                              Pull Config
                            </button>
                          </td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                  `
              }
            </div>
            `
            : ''
        }

        <!-- Card 3: Active Device Token & Heartbeat Telemetry -->
        <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 22px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.2rem;">💓</span>
              <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #f0f6fc;">Commander Heartbeat & Synchronization</h4>
            </div>
            ${
              isEnrolled
                ? `<span style="padding: 2px 8px; border-radius: 4px; background: rgba(46, 160, 67, 0.15); color: #3fb950; font-size: 0.76rem; font-weight: 600;">ACTIVE NODE SYNC</span>`
                : `<span style="padding: 2px 8px; border-radius: 4px; background: rgba(139, 148, 158, 0.15); color: #8b949e; font-size: 0.76rem;">NOT ENROLLED</span>`
            }
          </div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 16px; font-size: 0.82rem;">
            <div style="background: #0d131f; padding: 12px; border-radius: 6px; border: 1px solid #1e293b;">
              <div style="color: #8b949e; font-size: 0.72rem; text-transform: uppercase;">Enrolled Node ID</div>
              <div style="font-family: monospace; color: #f0f6fc; margin-top: 4px; font-weight: 600;">${prof.nodeId || 'None'}</div>
            </div>
            <div style="background: #0d131f; padding: 12px; border-radius: 6px; border: 1px solid #1e293b;">
              <div style="color: #8b949e; font-size: 0.72rem; text-transform: uppercase;">Node Hostname</div>
              <div style="color: #58a6ff; margin-top: 4px; font-weight: 600;">${prof.hostname || 'None'}</div>
            </div>
            <div style="background: #0d131f; padding: 12px; border-radius: 6px; border: 1px solid #1e293b;">
              <div style="color: #8b949e; font-size: 0.72rem; text-transform: uppercase;">Device Token</div>
              <div style="font-family: monospace; color: #8b949e; margin-top: 4px;">${prof.deviceToken ? '••••••••' + prof.deviceToken.slice(-6) : 'None'}</div>
            </div>
            <div style="background: #0d131f; padding: 12px; border-radius: 6px; border: 1px solid #1e293b;">
              <div style="color: #8b949e; font-size: 0.72rem; text-transform: uppercase;">Last Heartbeat</div>
              <div style="color: #f0f6fc; margin-top: 4px;">${prof.lastHeartbeat ? new Date(prof.lastHeartbeat).toLocaleTimeString() : 'None'}</div>
            </div>
          </div>

          <div style="display: flex; gap: 10px;">
            <button id="btnCmdManualHeartbeat" style="padding: 8px 16px; border-radius: 6px; background: #1f293d; border: 1px solid #334155; color: #f0f6fc; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
              💓 Send Heartbeat Now
            </button>
            <button id="btnCmdClearProfile" style="padding: 8px 16px; border-radius: 6px; background: #21262d; border: 1px solid #30363d; color: #f85149; font-size: 0.82rem; font-weight: 600; cursor: pointer;">
              Disconnect / Reset Device Token
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderConfigSection(): string {
    const saved = nebulaOverlayClient.loadSavedConfig();
    const networkName = saved?.network_name || 'sovereign-mesh';
    const caCert = saved?.ca_cert_pem || '';
    const nodeCert = saved?.node_cert_pem || '';
    const nodeKey = saved?.node_key_pem || '';
    const lighthouses = saved?.lighthouses?.join(', ') || '';
    const staticHosts = saved?.static_hosts ? JSON.stringify(saved.static_hosts, null, 2) : '';
    const listenPort = saved?.listen_port || 4242;

    return `
      <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 24px;">
        <h3 style="margin: 0 0 16px 0; font-size: 1.1rem; font-weight: 600; color: #f0f6fc;">Overlay Mesh Configuration</h3>

        <form id="nebulaConfigForm" style="display: flex; flex-direction: column; gap: 16px;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
            <div>
              <label style="display: block; font-size: 0.8rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">Network Name</label>
              <input id="cfgNetworkName" type="text" value="${escapeHtml(networkName)}" placeholder="sovereign-mesh" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-size: 0.85rem;" />
            </div>
            <div>
              <label style="display: block; font-size: 0.8rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">Listen UDP Port (0 for ephemeral)</label>
              <input id="cfgListenPort" type="number" value="${listenPort}" placeholder="4242" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-size: 0.85rem;" />
            </div>
          </div>

          <div>
            <label style="display: block; font-size: 0.8rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">Lighthouse Public Endpoint(s) (e.g. 198.51.100.1:4242)</label>
            <input id="cfgLighthouses" type="text" value="${escapeHtml(lighthouses)}" placeholder="198.51.100.1:4242, 203.0.113.5:4242" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-size: 0.85rem;" />
          </div>

          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <label style="font-size: 0.8rem; font-weight: 600; color: #8b949e;">CA Root Certificate (PEM Block)</label>
            </div>
            <textarea id="cfgCaCert" rows="4" placeholder="-----BEGIN NEBULA CERTIFICATE-----\n...\n-----END NEBULA CERTIFICATE-----" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.78rem; resize: vertical;">${escapeHtml(caCert)}</textarea>
          </div>

          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <label style="font-size: 0.8rem; font-weight: 600; color: #8b949e;">Host Node Certificate (PEM Block)</label>
              <button type="button" id="btnInspectNodeCert" style="background: none; border: none; color: #58a6ff; font-size: 0.78rem; cursor: pointer; text-decoration: underline;">Inspect Certificate</button>
            </div>
            <textarea id="cfgNodeCert" rows="4" placeholder="-----BEGIN NEBULA CERTIFICATE-----\n...\n-----END NEBULA CERTIFICATE-----" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.78rem; resize: vertical;">${escapeHtml(nodeCert)}</textarea>
          </div>

          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <label style="font-size: 0.8rem; font-weight: 600; color: #8b949e;">Host Private Key (X25519 PEM)</label>
              <button type="button" id="btnUseLastKey" style="background: none; border: none; color: #58a6ff; font-size: 0.78rem; cursor: pointer; text-decoration: underline;">Use Last Generated Key</button>
            </div>
            <textarea id="cfgNodeKey" rows="3" placeholder="-----BEGIN NEBULA X25519 PRIVATE KEY-----\n...\n-----END NEBULA X25519 PRIVATE KEY-----" style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.78rem; resize: vertical;">${escapeHtml(nodeKey)}</textarea>
          </div>

          <div>
            <label style="display: block; font-size: 0.8rem; font-weight: 600; color: #8b949e; margin-bottom: 6px;">Static Host Mappings (JSON overlayIP -> publicEndpoint)</label>
            <textarea id="cfgStaticHosts" rows="2" placeholder='{\n  "10.42.0.1": "198.51.100.1:4242"\n}' style="width: 100%; box-sizing: border-box; background: #0d131f; border: 1px solid #243048; border-radius: 6px; padding: 8px 12px; color: #f0f6fc; font-family: monospace; font-size: 0.78rem; resize: vertical;">${escapeHtml(staticHosts)}</textarea>
          </div>

          <div style="display: flex; gap: 12px; margin-top: 8px;">
            <button type="submit" style="padding: 10px 20px; border-radius: 6px; background: #238636; color: white; border: none; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
              Save & Connect
            </button>
            <button type="button" id="btnSaveOnly" style="padding: 10px 18px; border-radius: 6px; background: #21262d; border: 1px solid #30363d; color: #c9d1d9; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
              Save Configuration
            </button>
            <button type="button" id="btnLoadSample" style="padding: 10px 18px; border-radius: 6px; background: #21262d; border: 1px solid #30363d; color: #58a6ff; font-size: 0.86rem; font-weight: 600; cursor: pointer;">
              Load Sample Template
            </button>
          </div>
        </form>
      </div>
    `;
  }

  function renderKeygenSection(): string {
    const savedKeys = nebulaOverlayClient.getSavedKeypairs();

    return `
      <div style="background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 24px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <div>
            <h3 style="margin: 0; font-size: 1.1rem; font-weight: 600; color: #f0f6fc;">X25519 Keypair Generator</h3>
            <p style="margin: 4px 0 0 0; font-size: 0.82rem; color: #8b949e;">Generate Diffie-Hellman Noise keys directly using the compiled in-browser Go engine.</p>
          </div>
          <button id="btnExecuteKeygen" style="padding: 8px 18px; border-radius: 6px; background: #1f6feb; color: white; border: none; font-size: 0.84rem; font-weight: 600; cursor: pointer;">
            ⚡ Generate Keypair Now
          </button>
        </div>

        ${
          generatedKeypair
            ? `
            <div style="margin-top: 20px; padding: 18px; border-radius: 8px; background: #0d131f; border: 1px solid #238636;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                <span style="font-size: 0.82rem; font-weight: 700; color: #3fb950;">Generated Public Key (Send to your CA to sign):</span>
                <button class="btn-copy-text" data-copy="${escapeHtml(generatedKeypair.public_key)}" style="background: none; border: none; color: #58a6ff; font-size: 0.78rem; cursor: pointer;">Copy</button>
              </div>
              <pre style="background: #090d14; padding: 10px; border-radius: 6px; font-size: 0.76rem; color: #7ee787; margin: 0 0 14px 0; overflow-x: auto;">${escapeHtml(generatedKeypair.public_key)}</pre>

              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                <span style="font-size: 0.82rem; font-weight: 700; color: #f85149;">Generated Private Key (Keep secret):</span>
                <button class="btn-copy-text" data-copy="${escapeHtml(generatedKeypair.private_key)}" style="background: none; border: none; color: #58a6ff; font-size: 0.78rem; cursor: pointer;">Copy</button>
              </div>
              <pre style="background: #090d14; padding: 10px; border-radius: 6px; font-size: 0.76rem; color: #ff7b72; margin: 0; overflow-x: auto;">${escapeHtml(generatedKeypair.private_key)}</pre>

              <div style="margin-top: 14px; display: flex; gap: 10px;">
                <button id="btnApplyKeyToConfig" style="padding: 6px 14px; border-radius: 5px; background: #238636; color: white; border: none; font-size: 0.8rem; font-weight: 600; cursor: pointer;">
                  Apply Private Key to Config
                </button>
              </div>
            </div>
            `
            : ''
        }

        ${
          savedKeys.length > 0
            ? `
            <div style="margin-top: 24px;">
              <h4 style="margin: 0 0 10px 0; font-size: 0.9rem; font-weight: 600; color: #8b949e;">Recent Saved Keys in Browser Store (${savedKeys.length})</h4>
              <div style="display: flex; flex-direction: column; gap: 8px;">
                ${savedKeys.map((k, i) => `
                  <div style="padding: 10px 14px; background: #0d131f; border: 1px solid #1e293b; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-family: monospace; font-size: 0.76rem; color: #8b949e;">Key #${i + 1} (${k.public_key.split('\n')[1]?.slice(0, 20)}...)</span>
                    <button class="btn-copy-text" data-copy="${escapeHtml(k.public_key)}" style="background: none; border: none; color: #58a6ff; font-size: 0.76rem; cursor: pointer;">Copy Public Key</button>
                  </div>
                `).join('')}
              </div>
            </div>
            `
            : ''
        }
      </div>
    `;
  }

  function attachEventListeners() {
    // Tab switching
    container.querySelectorAll('.nebula-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = (btn as HTMLElement).dataset.tab as any;
        if (t) {
          activeTab = t;
          render();
        }
      });
    });

    // Start / Stop
    container.querySelector('#btnNebulaStart')?.addEventListener('click', async () => {
      const cfg = nebulaOverlayClient.loadSavedConfig();
      if (!cfg || !cfg.ca_cert_pem || !cfg.node_cert_pem) {
        activeTab = 'config';
        render();
        alert('Please configure your Nebula CA and Host certificates first.');
        return;
      }
      try {
        await nebulaOverlayClient.startOverlay(cfg);
        await updateStatus();
      } catch (e) {
        alert('Failed to start Nebula overlay: ' + e);
      }
    });

    container.querySelector('#btnNebulaStop')?.addEventListener('click', async () => {
      try {
        await nebulaOverlayClient.stopOverlay();
        await updateStatus();
      } catch (e) {
        alert('Failed to stop Nebula overlay: ' + e);
      }
    });

    // Refresh buttons
    container.querySelector('#btnRefreshStatus')?.addEventListener('click', updateStatus);
    container.querySelector('#btnRefreshPeers')?.addEventListener('click', updatePeers);
    container.querySelector('#btnQuickGenKey')?.addEventListener('click', () => {
      activeTab = 'keygen';
      render();
    });
    container.querySelector('#btnGoToConfig')?.addEventListener('click', () => {
      activeTab = 'config';
      render();
    });

    // Keygen
    container.querySelector('#btnExecuteKeygen')?.addEventListener('click', async () => {
      try {
        generatedKeypair = await nebulaOverlayClient.generateKeypair();
        render();
      } catch (e) {
        alert('Key generation failed: ' + e);
      }
    });

    container.querySelector('#btnApplyKeyToConfig')?.addEventListener('click', () => {
      if (generatedKeypair) {
        const cfg = nebulaOverlayClient.loadSavedConfig() || {
          network_name: 'sovereign-mesh',
          ca_cert_pem: '',
          node_cert_pem: '',
          node_key_pem: '',
        };
        cfg.node_key_pem = generatedKeypair.private_key;
        nebulaOverlayClient.saveConfig(cfg);
        activeTab = 'config';
        render();
        alert('Private key applied to configuration!');
      }
    });

    // Config form
    const configForm = container.querySelector('#nebulaConfigForm') as HTMLFormElement;
    if (configForm) {
      const saveHandler = (connectAfter: boolean) => {
        const netName = (container.querySelector('#cfgNetworkName') as HTMLInputElement).value;
        const port = parseInt((container.querySelector('#cfgListenPort') as HTMLInputElement).value || '4242', 10);
        const lhRaw = (container.querySelector('#cfgLighthouses') as HTMLInputElement).value;
        const ca = (container.querySelector('#cfgCaCert') as HTMLTextAreaElement).value;
        const cert = (container.querySelector('#cfgNodeCert') as HTMLTextAreaElement).value;
        const key = (container.querySelector('#cfgNodeKey') as HTMLTextAreaElement).value;

        const lighthouses = lhRaw.split(',').map(s => s.trim()).filter(Boolean);

        const config: OverlayNodeConfig = {
          network_name: netName,
          listen_port: port,
          lighthouses,
          ca_cert_pem: ca,
          node_cert_pem: cert,
          node_key_pem: key,
          punchy: true,
          drop_local_multicast: false,
        };

        nebulaOverlayClient.saveConfig(config);

        if (connectAfter) {
          nebulaOverlayClient.startOverlay(config).then(() => {
            activeTab = 'status';
            render();
          }).catch(err => {
            alert('Start failed: ' + err);
          });
        } else {
          alert('Configuration saved successfully!');
        }
      };

      configForm.addEventListener('submit', (e) => {
        e.preventDefault();
        saveHandler(true);
      });

      container.querySelector('#btnSaveOnly')?.addEventListener('click', () => {
        saveHandler(false);
      });

      container.querySelector('#btnLoadSample')?.addEventListener('click', () => {
        (container.querySelector('#cfgNetworkName') as HTMLInputElement).value = 'sovereign-mesh';
        (container.querySelector('#cfgListenPort') as HTMLInputElement).value = '4242';
        (container.querySelector('#cfgLighthouses') as HTMLInputElement).value = '198.51.100.1:4242';
      });

      container.querySelector('#btnInspectNodeCert')?.addEventListener('click', async () => {
        const certPem = (container.querySelector('#cfgNodeCert') as HTMLTextAreaElement).value;
        if (!certPem.trim()) {
          alert('Please paste a certificate PEM block first.');
          return;
        }
        try {
          const info = await nebulaOverlayClient.inspectCertificate(certPem);
          alert(`Certificate Valid!\nName: ${info.name}\nOverlay IP: ${info.ip}\nGroups: ${info.groups.join(', ') || 'none'}\nIssuer: ${info.issuer}`);
        } catch (e) {
          alert('Failed to parse certificate: ' + e);
        }
      });
    }

    // Copy buttons
    container.querySelectorAll('.btn-copy-text').forEach(btn => {
      btn.addEventListener('click', () => {
        const text = (btn as HTMLElement).dataset.copy || '';
        navigator.clipboard.writeText(text);
        const original = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = original;
        }, 1500);
      });
    });

    // ── Nebula Commander Event Handlers ──
    container.querySelector('#btnDismissCmdMsg')?.addEventListener('click', () => {
      commanderMessage = null;
      render();
    });

    const getCmdUrl = (): string => {
      const input = container.querySelector('#cmdServerUrl') as HTMLInputElement | null;
      const url = input?.value.trim() || 'http://localhost:8080';
      nebulaCommander.saveProfile({ serverUrl: url });
      return url;
    };

    container.querySelector('#btnCmdTestProbe')?.addEventListener('click', async () => {
      const url = getCmdUrl();
      try {
        commanderHealth = await nebulaCommander.checkHealth(url);
        commanderMessage = {
          type: 'success',
          text: `Nebula Commander is reachable (${commanderHealth.name || 'Server'} ${commanderHealth.version ? 'v' + commanderHealth.version : ''}) - Status: ${commanderHealth.status}`,
        };
      } catch (err: any) {
        commanderHealth = null;
        commanderMessage = {
          type: 'error',
          text: `Connection failed: ${err.message || String(err)}`,
        };
      }
      render();
    });

    container.querySelector('#btnCmdDevToken')?.addEventListener('click', async () => {
      const url = getCmdUrl();
      try {
        const token = await nebulaCommander.fetchDevToken(url);
        const keyInput = container.querySelector('#cmdApiKey') as HTMLInputElement | null;
        if (keyInput) keyInput.value = token;
        commanderMessage = { type: 'success', text: 'Development admin token acquired successfully from Commander!' };
      } catch (err: any) {
        commanderMessage = { type: 'error', text: `Failed to fetch dev-token: ${err.message || String(err)}` };
      }
      render();
    });

    container.querySelector('#btnCmdFetchNetworks')?.addEventListener('click', async () => {
      const url = getCmdUrl();
      const keyInput = container.querySelector('#cmdApiKey') as HTMLInputElement | null;
      const token = keyInput?.value.trim() || '';
      if (!token) {
        alert('Please enter an API Token or click "Get Dev Token" first.');
        return;
      }
      nebulaCommander.saveProfile({ apiKey: token });

      try {
        commanderUser = await nebulaCommander.getAuthMe(url, token);
        commanderNetworks = await nebulaCommander.listNetworks(url, token);
        if (commanderNetworks.length > 0) {
          const firstNet = commanderNetworks[0];
          nebulaCommander.saveProfile({ activeNetworkId: firstNet.id });
          commanderNodes = await nebulaCommander.listNodes(firstNet.id, url, token);
        }
        commanderMessage = {
          type: 'success',
          text: `Authenticated! Discovered ${commanderNetworks.length} network(s).`,
        };
      } catch (err: any) {
        commanderMessage = { type: 'error', text: `Authentication failed: ${err.message || String(err)}` };
      }
      render();
    });

    container.querySelector('#selCmdNetwork')?.addEventListener('change', async (e) => {
      const netId = (e.target as HTMLSelectElement).value;
      nebulaCommander.saveProfile({ activeNetworkId: netId });
      const url = getCmdUrl();
      try {
        commanderNodes = await nebulaCommander.listNodes(netId, url);
        render();
      } catch (err: any) {
        alert('Failed to load nodes: ' + err);
      }
    });

    container.querySelector('#btnCmdLoadNodes')?.addEventListener('click', async () => {
      const netSelect = container.querySelector('#selCmdNetwork') as HTMLSelectElement | null;
      const netId = netSelect?.value || nebulaCommander.getProfile().activeNetworkId;
      if (!netId) return;
      const url = getCmdUrl();
      try {
        commanderNodes = await nebulaCommander.listNodes(netId, url);
        render();
      } catch (err: any) {
        alert('Failed to reload nodes: ' + err);
      }
    });

    // Zero-Touch Device Enrollment
    container.querySelector('#formCmdEnroll')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = getCmdUrl();
      const codeInput = container.querySelector('#cmdEnrollCode') as HTMLInputElement | null;
      const code = codeInput?.value.trim() || '';
      if (!code) return;

      const submitBtn = container.querySelector('#btnSubmitEnroll') as HTMLButtonElement | null;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>⏳ Redeeming Code & Launching...</span>';
      }

      try {
        // 1. Redeem one-time enrollment code
        const enrollRes = await nebulaCommander.enrollDevice(code, url);

        // 2. Fetch complete signed YAML configuration
        const rawYaml = await nebulaCommander.fetchDeviceConfig(url, enrollRes.device_token);

        // 3. Apply config and start overlay tunnel
        await nebulaCommander.applyCommanderConfigAndStart(rawYaml, undefined, enrollRes.hostname);

        // 4. Send initial heartbeat
        await nebulaCommander.sendHeartbeat(url, enrollRes.node_id, enrollRes.device_token);

        commanderMessage = {
          type: 'success',
          text: `Enrolled successfully as "${enrollRes.hostname}"! Nebula overlay is now connected and reporting heartbeats.`,
        };
        await updateStatus();
      } catch (err: any) {
        commanderMessage = {
          type: 'error',
          text: `Enrollment failed: ${err.message || String(err)}`,
        };
        render();
      }
    });

    // Client-Side Keypair Self-Signing
    container.querySelector('#btnCmdExecuteSign')?.addEventListener('click', async () => {
      const url = getCmdUrl();
      const netSelect = container.querySelector('#selCmdNetwork') as HTMLSelectElement | null;
      const network_id = netSelect?.value || nebulaCommander.getProfile().activeNetworkId;
      if (!network_id) {
        alert('Please select a network first.');
        return;
      }

      const nameInput = container.querySelector('#cmdSignNodeName') as HTMLInputElement | null;
      const groupInput = container.querySelector('#cmdSignGroup') as HTMLInputElement | null;
      const ipInput = container.querySelector('#cmdSignSuggestedIp') as HTMLInputElement | null;

      const name = nameInput?.value.trim() || 'mesh-browser';
      const group = groupInput?.value.trim() || 'mesh-nodes';
      const suggested_ip = ipInput?.value.trim() || undefined;

      try {
        // 1. Generate fresh X25519 keypair in browser Go substrate
        const keypair = await nebulaOverlayClient.generateKeypair();

        // 2. Request Commander CA to sign our public key
        const signRes = await nebulaCommander.signClientKey({
          network_id,
          name,
          public_key: keypair.public_key,
          group,
          suggested_ip,
        }, url);

        // 3. If node was registered, retrieve full config YAML or construct with our private key
        let yamlConfig = '';
        if (signRes.node_id) {
          try {
            yamlConfig = await nebulaCommander.getNodeConfig(signRes.node_id, url);
          } catch {
            // fallback
          }
        }

        if (yamlConfig) {
          await nebulaCommander.applyCommanderConfigAndStart(yamlConfig, keypair.private_key, name);
        } else {
          // Fallback to structured config with signed cert & local private key
          const cfg: OverlayNodeConfig = {
            network_name: name,
            ca_cert_pem: signRes.ca_certificate || '',
            node_cert_pem: signRes.certificate,
            node_key_pem: keypair.private_key,
            punchy: true,
          };
          nebulaOverlayClient.saveConfig(cfg);
          await nebulaOverlayClient.startOverlay(cfg);
        }

        commanderMessage = {
          type: 'success',
          text: `Certificate signed by Commander! Allocated IP: ${signRes.ip_address}. Overlay tunnel running.`,
        };
        await updateStatus();
      } catch (err: any) {
        commanderMessage = {
          type: 'error',
          text: `Self-signing failed: ${err.message || String(err)}`,
        };
        render();
      }
    });

    // Pull config for specific node in table
    container.querySelectorAll('.btn-pull-node-cfg').forEach(btn => {
      btn.addEventListener('click', async () => {
        const nodeId = (btn as HTMLElement).dataset.nodeId;
        if (!nodeId) return;
        const url = getCmdUrl();
        try {
          const yaml = await nebulaCommander.getNodeConfig(nodeId, url);
          await nebulaCommander.applyCommanderConfigAndStart(yaml, undefined, `node-${nodeId}`);
          commanderMessage = {
            type: 'success',
            text: `Node config #${nodeId} applied and overlay connected!`,
          };
          await updateStatus();
        } catch (err: any) {
          alert(`Failed to pull node config: ${err.message || String(err)}`);
        }
      });
    });

    // Manual heartbeat
    container.querySelector('#btnCmdManualHeartbeat')?.addEventListener('click', async () => {
      const res = await nebulaCommander.sendHeartbeat();
      if (res.ok) {
        alert('Heartbeat acknowledged by Nebula Commander!');
      } else {
        alert('Failed to send heartbeat. Ensure device is enrolled and server is reachable.');
      }
      render();
    });

    // Disconnect Commander
    container.querySelector('#btnCmdClearProfile')?.addEventListener('click', () => {
      if (confirm('Disconnect this browser from Nebula Commander? Your device token will be cleared.')) {
        nebulaCommander.saveProfile({
          deviceToken: undefined,
          nodeId: undefined,
          hostname: undefined,
          lastHeartbeat: undefined,
        });
        commanderMessage = { type: 'info', text: 'Commander device registration cleared.' };
        render();
      }
    });
  }

  async function updateStatus() {
    currentStatus = await nebulaOverlayClient.fetchStatus();
    render();
  }

  async function updatePeers() {
    peersList = await nebulaOverlayClient.listPeers();
    render();
  }

  // Initial load
  nebulaOverlayClient.fetchStatus().then(st => {
    currentStatus = st;
    render();
  });

  const unsubscribe = nebulaOverlayClient.onStatusChange(st => {
    currentStatus = st;
    // Update live indicators if element is attached
    if (container.isConnected && activeTab === 'status') {
      render();
    }
  });

  (container as any)._cleanup = unsubscribe;

  return container;
}
