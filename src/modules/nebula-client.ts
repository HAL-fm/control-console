/**
 * Sovereign Nebula Mesh Client Interface for Mesh Browser.
 * Communicates with the in-process compiled Go Nebula engine via Tauri IPC.
 * Provides overlay status, cryptographic keypair generation, certificate validation,
 * and peer routing telemetry.
 */

export interface OverlayNodeConfig {
  network_name: string;
  ca_cert_pem: string;
  node_cert_pem: string;
  node_key_pem: string;
  lighthouses?: string[];
  static_hosts?: Record<string, string>;
  listen_port?: number;
  dev_name?: string;
  punchy?: boolean;
  drop_local_multicast?: boolean;
  raw_yaml?: string;
}

export interface OverlayStatus {
  state: 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';
  overlay_ip: string;
  node_name: string;
  network_name: string;
  groups: string[];
  uptime_sec: number;
  peer_count: number;
  tx_bytes: number;
  rx_bytes: number;
  error_message?: string;
}

export interface OverlayPeerInfo {
  overlay_ip: string;
  remote_addr: string;
  direct_punch: boolean;
  latency_ms: number;
  last_seen: string;
  cert_name: string;
  cert_groups: string[];
  tx_bytes: number;
  rx_bytes: number;
}

export interface NebulaKeypair {
  public_key: string;
  private_key: string;
}

export interface NebulaCertInfo {
  name: string;
  ip: string;
  groups: string[];
  is_ca: boolean;
  not_before: string;
  not_after: string;
  issuer: string;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getTauriCore(): { invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> } | null {
  if (typeof window !== 'undefined') {
    const tauri = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
    if (tauri && tauri.core) {
      return tauri.core;
    }
  }
  return null;
}

const STORAGE_KEY_CONFIG = 'mesh_browser_nebula_config';
const STORAGE_KEY_SAVED_KEYS = 'mesh_browser_nebula_saved_keys';

export class NebulaOverlayClient {
  private static instance: NebulaOverlayClient;
  private statusPollTimer: number | null = null;
  private subscribers: Array<(status: OverlayStatus) => void> = [];
  private cachedStatus: OverlayStatus = {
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

  private constructor() {
    this.startPolling();
  }

  public static getInstance(): NebulaOverlayClient {
    if (!NebulaOverlayClient.instance) {
      NebulaOverlayClient.instance = new NebulaOverlayClient();
    }
    return NebulaOverlayClient.instance;
  }

  public isAvailable(): boolean {
    return getTauriCore() !== null;
  }

  public async getVersion(): Promise<string> {
    const core = getTauriCore();
    if (!core) throw new Error('Tauri substrate not available');
    return core.invoke<string>('nebula_version');
  }

  public async generateKeypair(): Promise<NebulaKeypair> {
    const core = getTauriCore();
    if (!core) throw new Error('Tauri substrate not available');
    const kp = await core.invoke<NebulaKeypair>('nebula_generate_keypair');
    this.saveKeypairToHistory(kp);
    return kp;
  }

  public async inspectCertificate(certPem: string): Promise<NebulaCertInfo> {
    const core = getTauriCore();
    if (!core) throw new Error('Tauri substrate not available');
    return core.invoke<NebulaCertInfo>('nebula_inspect_cert', { certPem });
  }

  public async startOverlay(config: OverlayNodeConfig): Promise<string> {
    const core = getTauriCore();
    if (!core) throw new Error('Tauri substrate not available');
    this.saveConfig(config);
    const result = await core.invoke<string>('nebula_start', { config });
    await this.fetchStatus();
    return result;
  }

  public async stopOverlay(): Promise<string> {
    const core = getTauriCore();
    if (!core) throw new Error('Tauri substrate not available');
    const result = await core.invoke<string>('nebula_stop');
    await this.fetchStatus();
    return result;
  }

  public async fetchStatus(): Promise<OverlayStatus> {
    const core = getTauriCore();
    if (!core) {
      return this.cachedStatus;
    }
    try {
      const status = await core.invoke<OverlayStatus>('nebula_status');
      this.cachedStatus = status;
      this.notifySubscribers(status);
      return status;
    } catch (e) {
      const errStatus: OverlayStatus = {
        ...this.cachedStatus,
        state: 'ERROR',
        error_message: String(e),
      };
      this.cachedStatus = errStatus;
      this.notifySubscribers(errStatus);
      return errStatus;
    }
  }

  public async listPeers(): Promise<OverlayPeerInfo[]> {
    const core = getTauriCore();
    if (!core) return [];
    try {
      return await core.invoke<OverlayPeerInfo[]>('nebula_list_peers');
    } catch (e) {
      console.warn('Failed to query Nebula peers:', e);
      return [];
    }
  }

  public onStatusChange(callback: (status: OverlayStatus) => void): () => void {
    this.subscribers.push(callback);
    callback(this.cachedStatus);
    return () => {
      this.subscribers = this.subscribers.filter(cb => cb !== callback);
    };
  }

  private notifySubscribers(status: OverlayStatus) {
    for (const sub of this.subscribers) {
      try {
        sub(status);
      } catch (err) {
        console.error('Nebula status subscriber error:', err);
      }
    }
  }

  private startPolling() {
    if (this.statusPollTimer !== null) return;
    this.statusPollTimer = window.setInterval(async () => {
      if (getTauriCore()) {
        await this.fetchStatus();
      }
    }, 2500);
  }

  public loadSavedConfig(): OverlayNodeConfig | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  public saveConfig(config: OverlayNodeConfig): void {
    try {
      localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
    } catch (e) {
      console.warn('Failed to persist Nebula config:', e);
    }
  }

  public getSavedKeypairs(): NebulaKeypair[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED_KEYS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private saveKeypairToHistory(kp: NebulaKeypair): void {
    try {
      const history = this.getSavedKeypairs();
      history.unshift(kp);
      // Keep up to 10 keypairs
      localStorage.setItem(STORAGE_KEY_SAVED_KEYS, JSON.stringify(history.slice(0, 10)));
    } catch (e) {
      console.warn('Failed saving keypair to history:', e);
    }
  }
}

export const nebulaOverlayClient = NebulaOverlayClient.getInstance();
