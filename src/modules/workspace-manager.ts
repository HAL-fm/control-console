/**
 * Workspace Manager for Mesh Browser.
 * Introduces desktop-like workspaces (virtual contexts) to isolate
 * open tabs and panel workflows.
 */

export interface SovereignWorkspace {
  id: string;
  name: string;
  icon: string;
  description: string;
  tabIds: string[];
  activeTabId?: string;
  createdAt: string;
}

const STORAGE_KEY_WORKSPACES = 'mesh_workspaces_v2';

const DEFAULT_WORKSPACES: SovereignWorkspace[] = [
  {
    id: 'ws-dev',
    name: 'Dev Studio',
    icon: '💻',
    description: 'Code Studio, Host-FS, Terminal & Local Workspace',
    tabIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'ws-security',
    name: 'Security & PKI',
    icon: '🔐',
    description: 'Trust Manager, OpenBao Secrets Vault & Root CA',
    tabIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'ws-web',
    name: 'Web & Research',
    icon: '🌐',
    description: 'Sovereign Web Gateway & DOM-FS Inspector',
    tabIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'ws-swarm',
    name: 'Agent Swarm',
    icon: '💬',
    description: 'Matrix Mesh Operations & Ledger Provenance',
    tabIds: [],
    createdAt: new Date().toISOString(),
  },
];

class WorkspaceManager {
  private workspaces: SovereignWorkspace[] = [];
  private activeWorkspaceId: string = 'ws-dev';
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadState();
  }

  public getWorkspaces(): SovereignWorkspace[] {
    return JSON.parse(JSON.stringify(this.workspaces));
  }

  public getActiveWorkspace(): SovereignWorkspace {
    return (
      this.workspaces.find((w) => w.id === this.activeWorkspaceId) ||
      this.workspaces[0] ||
      DEFAULT_WORKSPACES[0]
    );
  }

  public getActiveWorkspaceId(): string {
    return this.activeWorkspaceId;
  }

  public setActiveWorkspace(id: string): void {
    const ws = this.workspaces.find((w) => w.id === id);
    if (ws && this.activeWorkspaceId !== id) {
      this.activeWorkspaceId = id;
      this.persist();
      this.notify();
    }
  }

  public createWorkspace(name: string, icon = '📁', description = 'Custom Sovereign Workspace'): SovereignWorkspace {
    const newWs: SovereignWorkspace = {
      id: `ws-${Date.now()}`,
      name: name.trim() || 'New Workspace',
      icon,
      description,
      tabIds: [],
      createdAt: new Date().toISOString(),
    };

    this.workspaces.push(newWs);
    this.activeWorkspaceId = newWs.id;
    this.persist();
    this.notify();
    return newWs;
  }

  public deleteWorkspace(id: string): boolean {
    if (this.workspaces.length <= 1) return false;
    const idx = this.workspaces.findIndex((w) => w.id === id);
    if (idx === -1) return false;

    this.workspaces.splice(idx, 1);
    if (this.activeWorkspaceId === id) {
      this.activeWorkspaceId = this.workspaces[0].id;
    }
    this.persist();
    this.notify();
    return true;
  }

  public assignTabToWorkspace(tabId: string, workspaceId = this.activeWorkspaceId): void {
    const ws = this.workspaces.find((w) => w.id === workspaceId);
    if (ws && !ws.tabIds.includes(tabId)) {
      ws.tabIds.push(tabId);
      ws.activeTabId = tabId;
      this.persist();
      this.notify();
    }
  }

  public removeTabFromWorkspaces(tabId: string): void {
    let changed = false;
    for (const ws of this.workspaces) {
      const idx = ws.tabIds.indexOf(tabId);
      if (idx !== -1) {
        ws.tabIds.splice(idx, 1);
        if (ws.activeTabId === tabId) {
          ws.activeTabId = ws.tabIds[0] || undefined;
        }
        changed = true;
      }
    }
    if (changed) {
      this.persist();
      this.notify();
    }
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(): void {
    this.listeners.forEach((cb) => cb());
  }

  private persist(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY_WORKSPACES,
        JSON.stringify({
          workspaces: this.workspaces,
          activeWorkspaceId: this.activeWorkspaceId,
        })
      );
    } catch (e) {
      console.warn('Failed to persist workspaces', e);
    }
  }

  private loadState(): void {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_WORKSPACES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
          this.workspaces = parsed.workspaces;
          this.activeWorkspaceId = parsed.activeWorkspaceId || this.workspaces[0].id;
          return;
        }
      }
    } catch {
      // Fall through to defaults
    }
    this.workspaces = JSON.parse(JSON.stringify(DEFAULT_WORKSPACES));
    this.activeWorkspaceId = 'ws-dev';
  }
}

export const workspaceManager = new WorkspaceManager();
