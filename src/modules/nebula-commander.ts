/**
 * Nebula Commander Client Interface for Mesh Browser.
 * Integrates with Nebula Commander instances (https://nebulacommander.com/docs/development/api/)
 * to configure overlay networks, redeem enrollment codes, self-sign certificates,
 * and fetch device configurations.
 */

import { nativeHttpRequest } from './native-bridge';
import { nebulaOverlayClient, OverlayNodeConfig } from './nebula-client';

export interface CommanderProfile {
  serverUrl: string;
  apiKey?: string; // JWT or dev-token
  deviceToken?: string; // Token received upon enrollment
  nodeId?: string;
  hostname?: string;
  activeNetworkId?: string;
  lastHeartbeat?: string;
  lastSync?: string;
}

export interface CommanderHealthResponse {
  status: string;
  name?: string;
  version?: string;
}

export interface CommanderUser {
  authenticated: boolean;
  sub?: string;
  email?: string;
  role?: string;
  system_role?: string;
}

export interface CommanderNetwork {
  id: string;
  name: string;
  subnet_cidr: string;
  role?: string;
  can_manage_nodes?: boolean;
  can_manage_firewall?: boolean;
}

export interface CommanderNode {
  id: string;
  network_id: string;
  hostname: string;
  ip_address: string;
  groups: string[];
  is_lighthouse: boolean;
  is_relay: boolean;
  platform: string;
  status: string;
  last_seen?: string;
}

export interface EnrollResponse {
  device_token: string;
  node_id: string;
  hostname: string;
}

export interface SignCertResponse {
  ip_address: string;
  certificate: string;
  ca_certificate?: string;
  node_id?: string;
  hostname?: string;
}

const STORAGE_KEY_COMMANDER = 'mesh_browser_nebula_commander_profile';

export class NebulaCommanderService {
  private static instance: NebulaCommanderService;
  private profile: CommanderProfile = {
    serverUrl: 'http://localhost:8080',
  };
  private heartbeatTimer: number | null = null;
  private subscribers: Array<(profile: CommanderProfile) => void> = [];

  private constructor() {
    this.loadProfile();
    this.startHeartbeatLoop();
  }

  public static getInstance(): NebulaCommanderService {
    if (!NebulaCommanderService.instance) {
      NebulaCommanderService.instance = new NebulaCommanderService();
    }
    return NebulaCommanderService.instance;
  }

  public getProfile(): CommanderProfile {
    return { ...this.profile };
  }

  public saveProfile(updates: Partial<CommanderProfile>): void {
    this.profile = { ...this.profile, ...updates };
    try {
      localStorage.setItem(STORAGE_KEY_COMMANDER, JSON.stringify(this.profile));
    } catch (e) {
      console.warn('Failed saving Nebula Commander profile to localStorage:', e);
    }
    this.notifySubscribers();
  }

  public subscribe(cb: (profile: CommanderProfile) => void): () => void {
    this.subscribers.push(cb);
    cb(this.getProfile());
    return () => {
      this.subscribers = this.subscribers.filter(s => s !== cb);
    };
  }

  private notifySubscribers() {
    const prof = this.getProfile();
    this.subscribers.forEach(cb => {
      try {
        cb(prof);
      } catch (err) {
        console.error('Commander subscriber error:', err);
      }
    });
  }

  private loadProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_COMMANDER);
      if (raw) {
        this.profile = { ...this.profile, ...JSON.parse(raw) };
      }
    } catch {
      // Keep defaults
    }
  }

  private sanitizeUrl(url?: string): string {
    const target = (url || this.profile.serverUrl || '').trim();
    return target.replace(/\/+$/, '');
  }

  /**
   * Health and root check: GET /api/health or GET /api
   */
  public async checkHealth(url?: string): Promise<CommanderHealthResponse> {
    const base = this.sanitizeUrl(url);
    if (!base) throw new Error('Nebula Commander server URL is required');

    // First try /api/health
    const healthUrl = `${base}/api/health`;
    const resp = await nativeHttpRequest(healthUrl, 'GET', { Accept: 'application/json' });

    if (resp.ok) {
      try {
        const data = JSON.parse(resp.body);
        return {
          status: data.status || 'healthy',
          name: 'Nebula Commander',
        };
      } catch {
        return { status: 'healthy', name: 'Nebula Commander' };
      }
    }

    // Fallback: try GET /api root
    const rootUrl = `${base}/api`;
    const rootResp = await nativeHttpRequest(rootUrl, 'GET', { Accept: 'application/json' });
    if (rootResp.ok) {
      try {
        const rootData = JSON.parse(rootResp.body);
        return {
          status: rootData.status || 'online',
          name: rootData.name || 'Nebula Commander',
          version: rootData.version,
        };
      } catch {
        return { status: 'online', name: 'Nebula Commander' };
      }
    }

    throw new Error(`Commander health probe failed (${resp.status} ${resp.statusText})`);
  }

  /**
   * Fetch development/standalone admin token: GET /api/auth/dev-token
   */
  public async fetchDevToken(url?: string): Promise<string> {
    const base = this.sanitizeUrl(url);
    const tokenUrl = `${base}/api/auth/dev-token`;
    const resp = await nativeHttpRequest(tokenUrl, 'GET', { Accept: 'application/json' });

    if (!resp.ok) {
      throw new Error(`Failed to acquire dev-token: ${resp.status} ${resp.body}`);
    }

    const data = JSON.parse(resp.body);
    const token = data.token || data.access_token;
    if (!token) throw new Error('Server returned empty token payload');

    this.saveProfile({ apiKey: token });
    return token;
  }

  /**
   * Check current user authentication: GET /api/auth/me
   */
  public async getAuthMe(url?: string, token?: string): Promise<CommanderUser> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (tok) {
      headers['Authorization'] = `Bearer ${tok}`;
    }

    const resp = await nativeHttpRequest(`${base}/api/auth/me`, 'GET', headers);
    if (!resp.ok) {
      return { authenticated: false };
    }

    try {
      return JSON.parse(resp.body);
    } catch {
      return { authenticated: false };
    }
  }

  /**
   * Redeem one-time enrollment code: POST /api/device/enroll
   * Public endpoint, returns device_token, node_id, hostname.
   */
  public async enrollDevice(code: string, url?: string): Promise<EnrollResponse> {
    const base = this.sanitizeUrl(url);
    const trimmedCode = code.trim();
    if (!trimmedCode) throw new Error('Enrollment code cannot be empty');

    const enrollUrl = `${base}/api/device/enroll`;
    const resp = await nativeHttpRequest(
      enrollUrl,
      'POST',
      {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      JSON.stringify({ code: trimmedCode })
    );

    if (!resp.ok) {
      throw new Error(`Enrollment failed (${resp.status}): ${resp.body || resp.statusText}`);
    }

    const data: EnrollResponse = JSON.parse(resp.body);
    this.saveProfile({
      serverUrl: base,
      deviceToken: data.device_token,
      nodeId: data.node_id,
      hostname: data.hostname,
      lastSync: new Date().toISOString(),
    });

    return data;
  }

  /**
   * Fetch device's full YAML configuration with inline PKI: GET /api/device/config
   * Authenticated via device token.
   */
  public async fetchDeviceConfig(url?: string, deviceToken?: string): Promise<string> {
    const base = this.sanitizeUrl(url);
    const tok = deviceToken || this.profile.deviceToken;
    if (!tok) throw new Error('Device token is required to fetch device configuration');

    const configUrl = `${base}/api/device/config`;
    const resp = await nativeHttpRequest(configUrl, 'GET', {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/yaml, text/plain, */*',
    });

    if (!resp.ok) {
      throw new Error(`Failed to fetch device config (${resp.status}): ${resp.body}`);
    }

    return resp.body;
  }

  /**
   * Fetch device split-horizon DNS configuration: GET /api/device/dns-client-config
   */
  public async fetchDeviceDnsConfig(
    url?: string,
    deviceToken?: string
  ): Promise<{ domain: string; dns_servers: string[] } | null> {
    const base = this.sanitizeUrl(url);
    const tok = deviceToken || this.profile.deviceToken;
    if (!tok) return null;

    const dnsUrl = `${base}/api/device/dns-client-config`;
    const resp = await nativeHttpRequest(dnsUrl, 'GET', {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/json',
    });

    if (resp.status === 404) return null; // DNS not enabled on network
    if (!resp.ok) return null;

    try {
      return JSON.parse(resp.body);
    } catch {
      return null;
    }
  }

  /**
   * Send heartbeat to keep node active on Commander: POST /api/nodes/{node_id}/heartbeat
   */
  public async sendHeartbeat(
    url?: string,
    nodeId?: string,
    deviceToken?: string
  ): Promise<{ ok: boolean; last_seen?: string }> {
    const base = this.sanitizeUrl(url);
    const nId = nodeId || this.profile.nodeId;
    const tok = deviceToken || this.profile.deviceToken;

    if (!base || !nId || !tok) {
      return { ok: false };
    }

    const hbUrl = `${base}/api/nodes/${nId}/heartbeat`;
    const resp = await nativeHttpRequest(
      hbUrl,
      'POST',
      {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      JSON.stringify({ interval_seconds: 30 })
    );

    if (resp.ok) {
      const now = new Date().toISOString();
      this.saveProfile({ lastHeartbeat: now });
      try {
        return JSON.parse(resp.body);
      } catch {
        return { ok: true, last_seen: now };
      }
    }

    return { ok: false };
  }

  /**
   * List networks: GET /api/networks
   */
  public async listNetworks(url?: string, token?: string): Promise<CommanderNetwork[]> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    if (!tok) throw new Error('API token required to query Commander networks');

    const resp = await nativeHttpRequest(`${base}/api/networks`, 'GET', {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/json',
    });

    if (!resp.ok) {
      throw new Error(`Failed to list networks (${resp.status}): ${resp.body}`);
    }

    return JSON.parse(resp.body);
  }

  /**
   * List nodes: GET /api/nodes?network_id=...
   */
  public async listNodes(networkId?: string, url?: string, token?: string): Promise<CommanderNode[]> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    if (!tok) throw new Error('API token required to query Commander nodes');

    let endpoint = `${base}/api/nodes`;
    if (networkId) {
      endpoint += `?network_id=${encodeURIComponent(networkId)}`;
    }

    const resp = await nativeHttpRequest(endpoint, 'GET', {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/json',
    });

    if (!resp.ok) {
      throw new Error(`Failed to list nodes (${resp.status}): ${resp.body}`);
    }

    return JSON.parse(resp.body);
  }

  /**
   * Client-side Keypair Self-Signing: POST /api/certificates/sign
   * The browser generates its own private key locally and sends public_key to Commander to be signed.
   */
  public async signClientKey(
    params: {
      network_id: string;
      name: string;
      public_key: string;
      group?: string;
      suggested_ip?: string;
      duration_days?: number;
    },
    url?: string,
    token?: string
  ): Promise<SignCertResponse> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    if (!tok) throw new Error('API token required to sign host certificate');

    const signUrl = `${base}/api/certificates/sign`;
    const resp = await nativeHttpRequest(
      signUrl,
      'POST',
      {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      JSON.stringify(params)
    );

    if (!resp.ok) {
      throw new Error(`Failed to sign certificate (${resp.status}): ${resp.body}`);
    }

    const res: SignCertResponse = JSON.parse(resp.body);
    if (res.node_id) {
      this.saveProfile({ nodeId: res.node_id, hostname: params.name });
    }
    return res;
  }

  /**
   * Get generated YAML for specific node: GET /api/nodes/{node_id}/config
   */
  public async getNodeConfig(nodeId: string, url?: string, token?: string): Promise<string> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    if (!tok) throw new Error('API token required to retrieve node config');

    const configUrl = `${base}/api/nodes/${nodeId}/config`;
    const resp = await nativeHttpRequest(configUrl, 'GET', {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/yaml, text/plain, */*',
    });

    if (!resp.ok) {
      throw new Error(`Failed to fetch node ${nodeId} config (${resp.status}): ${resp.body}`);
    }

    return resp.body;
  }

  /**
   * Create one-time enrollment code for a node: POST /api/device/enrollment-codes
   */
  public async createEnrollmentCode(
    nodeId: string,
    expiresInHours = 24,
    url?: string,
    token?: string
  ): Promise<{ code: string; expires_at: string; node_id: string; hostname: string }> {
    const base = this.sanitizeUrl(url);
    const tok = token || this.profile.apiKey;
    if (!tok) throw new Error('API token required to create enrollment code');

    const codeUrl = `${base}/api/device/enrollment-codes`;
    const resp = await nativeHttpRequest(
      codeUrl,
      'POST',
      {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      JSON.stringify({ node_id: nodeId, expires_in_hours: expiresInHours })
    );

    if (!resp.ok) {
      throw new Error(`Failed to create enrollment code (${resp.status}): ${resp.body}`);
    }

    return JSON.parse(resp.body);
  }

  /**
   * Apply raw YAML from Commander directly to the compiled Nebula Go engine and connect.
   */
  public async applyCommanderConfigAndStart(
    rawYaml: string,
    privateKeyPem?: string,
    networkName?: string
  ): Promise<string> {
    let finalYaml = rawYaml;

    // If privateKeyPem is provided and YAML has an empty or placeholder key, inject it
    if (privateKeyPem && (!finalYaml.includes('key: |') || finalYaml.includes('key: ""'))) {
      const indentedKey = privateKeyPem
        .trim()
        .split('\n')
        .map(l => '    ' + l)
        .join('\n');
      if (finalYaml.includes('key: ""')) {
        finalYaml = finalYaml.replace('key: ""', `key: |\n${indentedKey}`);
      } else if (finalYaml.includes('pki:')) {
        finalYaml = finalYaml.replace('pki:', `pki:\n  key: |\n${indentedKey}`);
      }
    }

    const config: OverlayNodeConfig = {
      network_name: networkName || this.profile.hostname || 'commander-mesh',
      ca_cert_pem: '',
      node_cert_pem: '',
      node_key_pem: privateKeyPem || '',
      raw_yaml: finalYaml,
    };

    nebulaOverlayClient.saveConfig(config);
    return await nebulaOverlayClient.startOverlay(config);
  }

  /**
   * Background Heartbeat Loop (every 30 seconds)
   */
  private startHeartbeatLoop() {
    if (this.heartbeatTimer !== null) return;

    this.heartbeatTimer = window.setInterval(async () => {
      if (this.profile.deviceToken && this.profile.nodeId) {
        const st = await nebulaOverlayClient.fetchStatus();
        if (st.state === 'CONNECTED') {
          await this.sendHeartbeat();
        }
      }
    }, 30000);
  }
}

export const nebulaCommander = NebulaCommanderService.getInstance();
