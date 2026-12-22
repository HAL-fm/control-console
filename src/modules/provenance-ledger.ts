/**
 * HAL-fm Epistemic Engine & Provenance Ledger.
 * Tracks every content entry, model prompt, consent record, and WASM execution.
 * Aligns with CloudEvents v1.0 specification for mesh federation.
 */

import { appendAction } from './ledger-service';

export interface LedgerEvent {
  id: string;
  source: string;
  type: string;
  specversion: '1.0';
  time: string;
  datacontenttype: 'application/json';
  data: {
    resource: string;
    action: string;
    participant: 'human' | 'agent' | 'process' | 'wasm_module';
    participantId: string;
    consentBasis: 'explicit_user_action' | 'delegated_policy' | 'system_bootstrap' | 'revoked';
    contentDigest?: string;
    metadata?: Record<string, unknown>;
  };
}

class ProvenanceLedger {
  private events: LedgerEvent[] = [];
  private listeners: Array<(events: LedgerEvent[]) => void> = [];

  constructor() {
    this.loadFromStorage();
    // Seed initial bootstrap event if empty
    if (this.events.length === 0) {
      this.record({
        type: 'org.halfm.ledger.bootstrap',
        resource: 'mesh://system',
        action: 'substrate_initialized',
        participant: 'process',
        participantId: 'mesh-browser-substrate',
        consentBasis: 'system_bootstrap',
        metadata: {
          platform: navigator.userAgent,
          timestamp: Date.now(),
        },
      });
    }
  }

  public record(params: {
    type: string;
    resource: string;
    action: string;
    participant: 'human' | 'agent' | 'process' | 'wasm_module';
    participantId: string;
    consentBasis: 'explicit_user_action' | 'delegated_policy' | 'system_bootstrap' | 'revoked';
    contentDigest?: string;
    metadata?: Record<string, unknown>;
  }): LedgerEvent {
    const event: LedgerEvent = {
      id: crypto.randomUUID ? crypto.randomUUID() : `ev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      source: 'urn:halfm:node:mesh-browser',
      type: params.type,
      specversion: '1.0',
      time: new Date().toISOString(),
      datacontenttype: 'application/json',
      data: {
        resource: params.resource,
        action: params.action,
        participant: params.participant,
        participantId: params.participantId,
        consentBasis: params.consentBasis,
        contentDigest: params.contentDigest,
        metadata: params.metadata,
      },
    };

    this.events.unshift(event);
    if (this.events.length > 1000) {
      this.events.pop();
    }

    // The chain is the record: every action is signed into Diverge's ledger
    // beside it. This array is only the session's view, for the drawer.
    void appendAction({
      resource: params.resource,
      action: params.action,
      participant: params.participant,
      participantId: params.participantId,
      consentBasis: params.consentBasis,
      contentDigest: params.contentDigest,
      metadata: params.metadata,
    }).then((result) => {
      if (!result.ok) {
        console.warn('[provenance-ledger] not signed into the ledger:', result.said);
      }
    });

    this.saveToStorage();
    this.notify();
    return event;
  }

  public getEvents(): LedgerEvent[] {
    return [...this.events];
  }

  public clear(): void {
    this.events = [];
    this.saveToStorage();
    this.notify();
  }

  public subscribe(callback: (events: LedgerEvent[]) => void): () => void {
    this.listeners.push(callback);
    callback(this.getEvents());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  private notify(): void {
    const current = this.getEvents();
    for (const listener of this.listeners) {
      listener(current);
    }
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem('mesh_provenance_ledger', JSON.stringify(this.events));
    } catch (e) {
      console.warn('Failed to save ledger to localStorage', e);
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem('mesh_provenance_ledger');
      if (raw) {
        this.events = JSON.parse(raw);
      }
    } catch (e) {
      console.warn('Failed to load ledger from localStorage', e);
    }
  }
}

export const ledger = new ProvenanceLedger();
