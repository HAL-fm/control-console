/**
 * Tab Manager for Mesh Browser.
 * Handles state for multi-tab browsing on desktop and mobile.
 */

import { resolveOmniboxInput, ResolvedInput } from './url-resolver';
import { ledger } from './provenance-ledger';
import { workspaceManager } from './workspace-manager';

export interface Tab {
  id: string;
  title: string;
  url: string;
  displayUrl: string;
  favicon?: string;
  isLoading: boolean;
  securityType: 'secure' | 'insecure' | 'internal' | 'local';
  isInternal: boolean;
  history: string[];
  historyIndex: number;
  workspaceId?: string;
}

class TabManager {
  private tabs: Tab[] = [];
  private activeTabId = '';
  private listeners: Array<(tabs: Tab[], activeId: string) => void> = [];

  constructor() {
    // Start with a home tab
    this.createTab('mesh://home', 'Home', true);
  }

  public createTab(inputUrl = 'mesh://home', title = 'New Tab', activate = true, targetWorkspaceId?: string): Tab {
    const resolved = resolveOmniboxInput(inputUrl);
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const wsId = targetWorkspaceId || workspaceManager.getActiveWorkspaceId();

    const tab: Tab = {
      id,
      title: title || (resolved.isInternal ? 'Mesh Home' : resolved.url),
      url: resolved.url,
      displayUrl: resolved.displayUrl,
      isLoading: false,
      securityType: resolved.securityType,
      isInternal: resolved.isInternal,
      history: [resolved.url],
      historyIndex: 0,
      workspaceId: wsId,
    };

    this.tabs.push(tab);
    workspaceManager.assignTabToWorkspace(id, wsId);

    ledger.record({
      type: 'org.halfm.tab.created',
      resource: tab.url,
      action: 'open_tab',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { tabId: id, initialUrl: tab.url, workspaceId: wsId },
    });

    if (activate || !this.activeTabId) {
      this.activeTabId = id;
    }

    this.notify();
    return tab;
  }

  public getTabs(): Tab[] {
    return [...this.tabs];
  }

  public getTabsForWorkspace(workspaceId: string): Tab[] {
    return this.tabs.filter((t) => (t.workspaceId || 'ws-dev') === workspaceId);
  }

  public getActiveTab(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeTabId) || this.tabs[0];
  }

  public getActiveTabId(): string {
    return this.activeTabId;
  }

  public activateTab(id: string): void {
    if (this.tabs.some((t) => t.id === id)) {
      this.activeTabId = id;
      this.notify();
    }
  }

  public closeTab(id: string): void {
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;

    this.tabs.splice(idx, 1);
    workspaceManager.removeTabFromWorkspaces(id);

    if (this.activeTabId === id) {
      if (this.tabs.length > 0) {
        const nextIdx = Math.min(idx, this.tabs.length - 1);
        this.activeTabId = this.tabs[nextIdx].id;
      } else {
        // If all tabs closed, create a fresh new tab
        this.createTab('mesh://home', 'Mesh Home', true);
        return;
      }
    }

    this.notify();
  }

  public navigateActiveTab(input: string): void {
    const tab = this.getActiveTab();
    if (!tab) return;

    const resolved: ResolvedInput = resolveOmniboxInput(input);
    tab.url = resolved.url;
    tab.displayUrl = resolved.displayUrl;
    tab.title = resolved.isInternal ? this.formatInternalTitle(resolved.url) : resolved.url;
    tab.isInternal = resolved.isInternal;
    tab.securityType = resolved.securityType;
    tab.isLoading = true;

    // History tracking
    tab.history = tab.history.slice(0, tab.historyIndex + 1);
    tab.history.push(resolved.url);
    tab.historyIndex = tab.history.length - 1;

    ledger.record({
      type: 'org.halfm.page.navigate',
      resource: resolved.url,
      action: 'navigate',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { tabId: tab.id, isSearch: resolved.isSearch, security: resolved.securityType },
    });

    this.notify();

    // Reset loading state after a brief delay
    setTimeout(() => {
      tab.isLoading = false;
      this.notify();
    }, 600);
  }

  public canGoBack(tab = this.getActiveTab()): boolean {
    return !!tab && tab.historyIndex > 0;
  }

  public canGoForward(tab = this.getActiveTab()): boolean {
    return !!tab && tab.historyIndex < tab.history.length - 1;
  }

  public goBack(): void {
    const tab = this.getActiveTab();
    if (!tab || !this.canGoBack(tab)) return;

    tab.historyIndex--;
    const prevUrl = tab.history[tab.historyIndex];
    const resolved = resolveOmniboxInput(prevUrl);
    tab.url = resolved.url;
    tab.displayUrl = resolved.displayUrl;
    tab.isInternal = resolved.isInternal;
    tab.securityType = resolved.securityType;
    this.notify();
  }

  public goForward(): void {
    const tab = this.getActiveTab();
    if (!tab || !this.canGoForward(tab)) return;

    tab.historyIndex++;
    const nextUrl = tab.history[tab.historyIndex];
    const resolved = resolveOmniboxInput(nextUrl);
    tab.url = resolved.url;
    tab.displayUrl = resolved.displayUrl;
    tab.isInternal = resolved.isInternal;
    tab.securityType = resolved.securityType;
    this.notify();
  }

  public reloadActiveTab(): void {
    const tab = this.getActiveTab();
    if (!tab) return;
    tab.isLoading = true;
    this.notify();
    setTimeout(() => {
      tab.isLoading = false;
      this.notify();
    }, 500);
  }

  public subscribe(callback: (tabs: Tab[], activeId: string) => void): () => void {
    this.listeners.push(callback);
    callback(this.getTabs(), this.activeTabId);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  private notify() {
    const currentTabs = this.getTabs();
    for (const l of this.listeners) {
      l(currentTabs, this.activeTabId);
    }
  }

  private formatInternalTitle(url: string): string {
    switch (url) {
      case 'mesh://home':
        return 'Mesh Portal';
      case 'mesh://ledger':
        return 'Provenance Ledger';
      case 'mesh://wasm':
        return 'WASM Modules';
      case 'mesh://matrix':
        return 'Matrix Operations';
      case 'mesh://playground':
        return 'WASM Playground';
      case 'mesh://studio':
      case 'mesh://neovim':
      case 'mesh://git':
        return 'Sovereign Code Studio (Neovim & Git)';
      case 'mesh://trust':
      case 'mesh://pki':
      case 'mesh://openbao':
        return 'PKI & OpenBao Trust Manager';
      case 'mesh://devtools':
      case 'mesh://domfs':
        return 'Sovereign DevTools & DOM-FS';
      case 'mesh://fs':
        return 'Host Filesystem Workspace';
      case 'mesh://terminal':
        return 'Sovereign Developer Terminal';
      case 'mesh://pkg':
        return 'Mesh Package Manager (mpm)';
      case 'mesh://js':
        return 'Native JavaScript REPL';
      case 'mesh://wasm-build':
        return 'WASM Build Runtime';
      case 'mesh://wizard':
      case 'mesh://setup':
        return 'Substrate Configuration Wizard';
      default:
        return url;
    }
  }
}

export const tabManager = new TabManager();
