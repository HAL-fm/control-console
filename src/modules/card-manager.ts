/**
 * Portal Card Manager for Mesh Browser.
 * Handles creation, dynamic reconfiguration, ordering, and localStorage persistence
 * of all portal cards on mesh://home. Records all configuration changes to HAL-fm Ledger.
 */

import { ledger } from './provenance-ledger';

export type CardBadgeType = 'local' | 'internal' | 'secure' | 'enterprise';
export type CardActionType = 'navigate' | 'new_tab' | 'drawer_matrix' | 'drawer_ledger' | 'drawer_wasm';

export interface PortalCard {
  id: string;
  title: string;
  description: string;
  icon: string;
  badgeText: string;
  badgeType: CardBadgeType;
  actionType: CardActionType;
  targetUrl?: string;
  isSystem?: boolean;
}

export const DEFAULT_CARDS: PortalCard[] = [
  {
    id: 'card-wizard',
    title: 'Substrate Configuration Wizard',
    description: 'Interactive step-by-step setup: Participant Keyring, OpenBao Vault & PKI, Git Workspace, Matrix Bridge, and Substrate Runtime.',
    icon: '🧙',
    badgeText: 'SETUP WIZARD',
    badgeType: 'enterprise',
    actionType: 'new_tab',
    targetUrl: 'mesh://wizard',
    isSystem: true,
  },
  {
    id: 'card-studio',
    title: 'Sovereign Code Studio (Neovim & Git)',
    description: 'Baked Neovim modal editor with Vim keybindings, buffer workspace, and integrated Git repository manager.',
    icon: '⌨️',
    badgeText: 'BAKED DEV',
    badgeType: 'internal',
    actionType: 'new_tab',
    targetUrl: 'mesh://studio',
    isSystem: true,
  },
  {
    id: 'card-trust',
    title: 'PKI & OpenBao Trust Manager',
    description: 'Private CA certificate store, FleetMDM leaf certificates, OpenBao secrets vault, and Ed25519 signing keys.',
    icon: '🔐',
    badgeText: 'VAULT & PKI',
    badgeType: 'secure',
    actionType: 'new_tab',
    targetUrl: 'mesh://trust',
    isSystem: true,
  },
  {
    id: 'card-devtools',
    title: 'Sovereign DevTools & DOM-FS',
    description: 'DOM-as-a-filesystem hierarchy explorer, embedded developer CLI terminal, package manager (mpm), and WASM build pipeline.',
    icon: '🛠️',
    badgeText: 'DEV COCKPIT',
    badgeType: 'internal',
    actionType: 'navigate',
    targetUrl: 'mesh://domfs',
    isSystem: true,
  },
  {
    id: 'card-hostfs',
    title: 'Local Host Filesystem (FS-Tree)',
    description: 'Explore the actual workstation disk filesystem uniformly like DOM-FS with breadcrumbs and live file editing.',
    icon: '📂',
    badgeText: 'LOCAL DISK',
    badgeType: 'local',
    actionType: 'navigate',
    targetUrl: 'mesh://fs',
    isSystem: true,
  },
  {
    id: 'card-matrix',
    title: 'Matrix Bridge Operations',
    description: 'Direct communications with Antigravity agents from mobile and desktop.',
    icon: '💬',
    badgeText: 'AGENT CHAT',
    badgeType: 'internal',
    actionType: 'drawer_matrix',
    isSystem: true,
  },
  {
    id: 'card-ledger',
    title: 'Provenance Ledger',
    description: 'Diverge’s ledger, verified offline by its keeper: chain, signatures and every edge’s standing — not the console’s own notes.',
    icon: '📜',
    badgeText: 'AUDIT TRAIL',
    badgeType: 'internal',
    actionType: 'new_tab',
    targetUrl: 'mesh://ledger',
    isSystem: true,
  },
  {
    id: 'card-factory',
    title: 'Microharness Factory',
    description: 'Agents, templates and images as the Diverge daemon holds them: what exists, what is deployed, and which digest each one runs.',
    icon: '🏭',
    badgeText: 'FACTORY',
    badgeType: 'internal',
    actionType: 'new_tab',
    targetUrl: 'mesh://factory',
    isSystem: true,
  },
];

const STORAGE_KEY = 'mesh_portal_cards_v4';

class CardManager {
  private cards: PortalCard[] = [];
  private listeners: Array<(cards: PortalCard[]) => void> = [];

  constructor() {
    this.loadCards();
  }

  public getCards(): PortalCard[] {
    return [...this.cards];
  }

  public getCard(id: string): PortalCard | undefined {
    return this.cards.find((c) => c.id === id);
  }

  public saveCard(card: Omit<PortalCard, 'id'> & { id?: string }): PortalCard {
    const isNew = !card.id || !this.cards.some((c) => c.id === card.id);
    let saved: PortalCard;

    if (isNew) {
      saved = {
        ...card,
        id: card.id || `card-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isSystem: false,
      };
      this.cards.push(saved);
      ledger.record({
        type: 'org.halfm.portal.card.created',
        resource: `portal://cards/${saved.id}`,
        action: 'create_card',
        participant: 'human',
        participantId: 'local-user',
        consentBasis: 'explicit_user_action',
        metadata: { title: saved.title, targetUrl: saved.targetUrl, actionType: saved.actionType },
      });
    } else {
      const idx = this.cards.findIndex((c) => c.id === card.id);
      saved = {
        ...this.cards[idx],
        ...card,
        id: card.id!,
      };
      this.cards[idx] = saved;
      ledger.record({
        type: 'org.halfm.portal.card.updated',
        resource: `portal://cards/${saved.id}`,
        action: 'update_card',
        participant: 'human',
        participantId: 'local-user',
        consentBasis: 'explicit_user_action',
        metadata: { title: saved.title, targetUrl: saved.targetUrl },
      });
    }

    this.persist();
    this.notify();
    return saved;
  }

  public deleteCard(id: string): boolean {
    const idx = this.cards.findIndex((c) => c.id === id);
    if (idx === -1) return false;

    const removed = this.cards.splice(idx, 1)[0];
    ledger.record({
      type: 'org.halfm.portal.card.deleted',
      resource: `portal://cards/${removed.id}`,
      action: 'delete_card',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { title: removed.title },
    });

    this.persist();
    this.notify();
    return true;
  }

  public moveCard(id: string, direction: 'up' | 'down'): boolean {
    const idx = this.cards.findIndex((c) => c.id === id);
    if (idx === -1) return false;

    if (direction === 'up' && idx > 0) {
      const temp = this.cards[idx - 1];
      this.cards[idx - 1] = this.cards[idx];
      this.cards[idx] = temp;
      this.persist();
      this.notify();
      return true;
    }

    if (direction === 'down' && idx < this.cards.length - 1) {
      const temp = this.cards[idx + 1];
      this.cards[idx + 1] = this.cards[idx];
      this.cards[idx] = temp;
      this.persist();
      this.notify();
      return true;
    }

    return false;
  }

  public resetToDefaults(): void {
    this.cards = JSON.parse(JSON.stringify(DEFAULT_CARDS));
    ledger.record({
      type: 'org.halfm.portal.cards.reset',
      resource: 'portal://cards',
      action: 'reset_default_cards',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { count: this.cards.length },
    });

    this.persist();
    this.notify();
  }

  public subscribe(cb: (cards: PortalCard[]) => void): () => void {
    this.listeners.push(cb);
    cb(this.getCards());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(): void {
    const current = this.getCards();
    this.listeners.forEach((cb) => cb(current));
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cards));
    } catch (e) {
      console.warn('Failed to persist portal cards', e);
    }
  }

  private loadCards(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.cards = parsed;
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to load stored portal cards, restoring defaults', e);
    }

    // Default seed
    this.cards = JSON.parse(JSON.stringify(DEFAULT_CARDS));
  }
}

export const cardManager = new CardManager();
