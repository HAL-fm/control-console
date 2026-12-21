/**
 * Sovereign DevTools Cockpit & Navigation Side-Panel.
 * Houses the DOM-FS Explorer, Sovereign Terminal, Package Manager,
 * Native JS REPL, and WASM Build Runtime.
 */

import { domFS } from './dom-fs';
import { WAT_TEMPLATES } from './wasm-compiler';

export type DevToolsTab = 'hostfs' | 'domfs' | 'matrix' | 'ledger' | 'terminal' | 'packages' | 'jsrepl' | 'wasm';
export type LspView = 'hostfs' | 'domfs' | 'matrix' | 'ledger';

class DevToolsPanelManager {
  private activeTab: DevToolsTab = 'hostfs';
  private isOpen: boolean = true;
  private width: number = 440;
  private selectedDomPath: string = '/';
  private selectedFile: string = 'attributes.json';
  private selectedWatTemplateId: string = WAT_TEMPLATES[0].id;

  private listeners: Array<() => void> = [];

  constructor() {
    this.selectedDomPath = domFS.getCurrentPath();
  }

  public getActiveTab(): DevToolsTab {
    return this.activeTab;
  }

  public setActiveTab(tab: DevToolsTab): void {
    this.activeTab = tab;
    this.notify();
  }

  public isPanelOpen(): boolean {
    return this.isOpen;
  }

  public togglePanel(): void {
    this.isOpen = !this.isOpen;
    this.notify();
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.notify();
  }

  public getWidth(): number {
    return this.width;
  }

  public setWidth(w: number): void {
    this.width = Math.max(300, Math.min(800, w));
    this.notify();
  }

  public getSelectedDomPath(): string {
    return this.selectedDomPath;
  }

  public setSelectedDomPath(path: string): void {
    this.selectedDomPath = path;
    domFS.setCurrentPath(path);
    domFS.highlightNode(path);
    this.notify();
  }

  public getSelectedFile(): string {
    return this.selectedFile;
  }

  public setSelectedFile(file: string): void {
    this.selectedFile = file;
    this.notify();
  }

  public getSelectedWatTemplateId(): string {
    return this.selectedWatTemplateId;
  }

  public setSelectedWatTemplateId(id: string): void {
    this.selectedWatTemplateId = id;
    this.notify();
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

export const devToolsPanel = new DevToolsPanelManager();
