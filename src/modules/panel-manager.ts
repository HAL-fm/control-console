/**
 * Sovereign Panel Manager for Mesh Browser.
 * Treats application functionality like bookmarks and models
 * traditional browser tabs as "Panel Promotions" into the focused workspace.
 */

import { ledger } from './provenance-ledger';

export type PanelId =
  | 'wizard'
  | 'studio'
  | 'trust'
  | 'domfs'
  | 'hostfs'
  | 'terminal'
  | 'packages'
  | 'jsrepl'
  | 'wasm'
  | 'matrix'
  | 'ledger'
  | 'home'
  | 'web';

export interface SovereignPanel {
  id: PanelId;
  title: string;
  icon: string;
  category: 'core' | 'devtools' | 'system' | 'web';
  badge: string;
  isPromoted: boolean; // True when promoted into the main workspace focus area
  targetUrl?: string;
  description: string;
}

export const SOVEREIGN_PANELS: SovereignPanel[] = [
  {
    id: 'wizard',
    title: 'Configuration Wizard',
    icon: '🧙',
    category: 'core',
    badge: 'SETUP',
    isPromoted: false,
    targetUrl: 'mesh://wizard',
    description: 'Interactive step-by-step setup: Keyring, Vault & PKI, Git, Matrix, and Substrate Runtime.',
  },
  {
    id: 'studio',
    title: 'Code Studio (Neovim & Git)',
    icon: '⌨️',
    category: 'core',
    badge: 'DEV',
    isPromoted: false,
    targetUrl: 'mesh://studio',
    description: 'Baked modal Neovim editor with Git repository workspace.',
  },
  {
    id: 'trust',
    title: 'PKI & OpenBao Trust Manager',
    icon: '🔐',
    category: 'core',
    badge: 'SECURITY',
    isPromoted: false,
    targetUrl: 'mesh://trust',
    description: 'Private Root CA, FleetMDM leaf certificates, and OpenBao secrets vault.',
  },
  {
    id: 'domfs',
    title: 'DOM-FS Hierarchy Explorer',
    icon: '📁',
    category: 'devtools',
    badge: 'DOM-FS',
    isPromoted: false,
    targetUrl: 'mesh://domfs',
    description: 'Treats the active webpage and browser DOM as an alternate filesystem.',
  },
  {
    id: 'hostfs',
    title: 'Host Filesystem Navigator',
    icon: '📂',
    category: 'devtools',
    badge: 'LOCAL-FS',
    isPromoted: false,
    targetUrl: 'mesh://fs',
    description: 'Native host disk filesystem tree with live file viewing & editing.',
  },
  {
    id: 'terminal',
    title: 'Sovereign CLI Terminal',
    icon: '💻',
    category: 'devtools',
    badge: 'CLI',
    isPromoted: false,
    targetUrl: 'mesh://terminal',
    description: 'Unified CLI combining DOM-FS, Native JS, and package management.',
  },
  {
    id: 'packages',
    title: 'Mesh Package Manager (mpm)',
    icon: '📦',
    category: 'devtools',
    badge: 'PKG',
    isPromoted: false,
    targetUrl: 'mesh://pkg',
    description: 'In-browser registry and loader for WASM runtimes and ESM libraries.',
  },
  {
    id: 'jsrepl',
    title: 'Native JavaScript REPL',
    icon: '⚡',
    category: 'devtools',
    badge: 'REPL',
    isPromoted: false,
    targetUrl: 'mesh://js',
    description: 'ECMAScript 2026 execution runtime with intercepted console stream.',
  },
  {
    id: 'wasm',
    title: 'WASM Build Runtime',
    icon: '⚙️',
    category: 'devtools',
    badge: 'COMPILER',
    isPromoted: false,
    targetUrl: 'mesh://wasm-build',
    description: 'In-browser WebAssembly text assembler and bytecode synthesizer.',
  },
  {
    id: 'matrix',
    title: 'Matrix Mesh Operations',
    icon: '💬',
    category: 'system',
    badge: 'CHAT',
    isPromoted: false,
    targetUrl: 'mesh://matrix',
    description: 'Direct communications with local and remote Antigravity agent swarms.',
  },
  {
    id: 'ledger',
    title: 'HAL-fm Epistemic Ledger',
    icon: '📜',
    category: 'system',
    badge: 'AUDIT',
    isPromoted: false,
    targetUrl: 'mesh://ledger',
    description: 'Cryptographic provenance trail for all consent, commits, and secrets.',
  },
];

export interface PromotedWorkspace {
  id: string;
  panelId: PanelId;
  title: string;
  icon: string;
  customUrl?: string;
  promotedAt: string;
}

class PanelManager {
  private panels: SovereignPanel[] = [];
  private promotedWorkspaces: PromotedWorkspace[] = [];
  private activeWorkspaceId: string = 'workspace-home';
  private listeners: Array<() => void> = [];

  constructor() {
    this.panels = JSON.parse(JSON.stringify(SOVEREIGN_PANELS));
    // Start with Home promoted
    this.promotedWorkspaces = [
      {
        id: 'workspace-home',
        panelId: 'home',
        title: 'Mesh Home',
        icon: '🏠',
        promotedAt: new Date().toLocaleTimeString(),
      },
    ];
  }

  public getPanels(): SovereignPanel[] {
    return [...this.panels];
  }

  public getPromotedWorkspaces(): PromotedWorkspace[] {
    return [...this.promotedWorkspaces];
  }

  public getActiveWorkspace(): PromotedWorkspace | undefined {
    return this.promotedWorkspaces.find((w) => w.id === this.activeWorkspaceId) || this.promotedWorkspaces[0];
  }

  public getActiveWorkspaceId(): string {
    return this.activeWorkspaceId;
  }

  public activateWorkspace(id: string): void {
    if (this.promotedWorkspaces.some((w) => w.id === id)) {
      this.activeWorkspaceId = id;
      this.notify();
    }
  }

  /**
   * Promotes a panel into the main focused workspace (replaces or creates a promoted workspace).
   */
  public promotePanel(panelId: PanelId, customTitle?: string, customUrl?: string): PromotedWorkspace {
    const panel = this.panels.find((p) => p.id === panelId);
    const existing = this.promotedWorkspaces.find((w) => w.panelId === panelId && w.customUrl === customUrl);

    if (existing) {
      this.activeWorkspaceId = existing.id;
      this.notify();
      return existing;
    }

    const title = customTitle || (panel ? panel.title : panelId);
    const icon = panel ? panel.icon : '🌐';
    const workspaceId = `workspace-${panelId}-${Date.now()}`;

    const ws: PromotedWorkspace = {
      id: workspaceId,
      panelId,
      title,
      icon,
      customUrl: customUrl || panel?.targetUrl,
      promotedAt: new Date().toLocaleTimeString(),
    };

    this.promotedWorkspaces.push(ws);
    this.activeWorkspaceId = workspaceId;

    if (panel) {
      panel.isPromoted = true;
    }

    this.notify();

    ledger.record({
      type: 'org.halfm.panel.promoted',
      resource: `panel://${panelId}`,
      action: 'promote_panel_to_workspace',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { panelId, title, workspaceId },
    });

    return ws;
  }

  /**
   * Demotes a promoted workspace back to the side-panel / shelf.
   */
  public demoteWorkspace(id: string): void {
    const idx = this.promotedWorkspaces.findIndex((w) => w.id === id);
    if (idx === -1) return;

    const removed = this.promotedWorkspaces.splice(idx, 1)[0];
    const panel = this.panels.find((p) => p.id === removed.panelId);
    if (panel) {
      panel.isPromoted = this.promotedWorkspaces.some((w) => w.panelId === panel.id);
    }

    if (this.activeWorkspaceId === id) {
      if (this.promotedWorkspaces.length > 0) {
        const nextIdx = Math.min(idx, this.promotedWorkspaces.length - 1);
        this.activeWorkspaceId = this.promotedWorkspaces[nextIdx].id;
      } else {
        // Always maintain Home
        this.promotePanel('home', 'Mesh Home', 'mesh://home');
        return;
      }
    }

    this.notify();

    ledger.record({
      type: 'org.halfm.panel.demoted',
      resource: `panel://${removed.panelId}`,
      action: 'demote_workspace_to_panel',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { panelId: removed.panelId, id },
    });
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
}

export const panelManager = new PanelManager();
