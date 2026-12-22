/**
 * Mesh Browser — Main Orchestration Layer.
 * Connects Tab Manager, Omnibox, Matrix Operations, WASM Engine, and HAL-fm Ledger.
 */

import { tabManager, Tab } from './modules/tab-manager';
import { matrixBridge, MatrixMessage } from './modules/matrix-client';
import { ledger, LedgerEvent } from './modules/provenance-ledger';
import { wasmHost } from './modules/wasm-runner';
import { PLAYGROUND_TEMPLATES, SUPPORTED_LANGUAGES, SupportedLanguage, runPlaygroundCode } from './modules/wasm-playground';
import { cardManager, PortalCard, CardBadgeType, CardActionType } from './modules/card-manager';
import { trustManager, PkiCertificate, OpenBaoSecret, CryptographicKey, OpenBaoConfig, OpenBaoTokenSelf, OpenBaoPolicy, MappedKvScope } from './modules/trust-manager';
import { codeStudio, WorkspaceConfig } from './modules/code-studio';
import { devToolsPanel } from './modules/devtools-panel';
import { renderDevToolsPanel } from './modules/devtools-view';
import { renderFactoryView } from './modules/factory-view';
import { renderLedgerView } from './modules/ledger-view';
import { hostFS } from './modules/host-fs';
import { domFS } from './modules/dom-fs';
import { panelManager } from './modules/panel-manager';
import { configWizard, WizardStepId, WizardDraftState } from './modules/config-wizard';
import {
  nativeOpenExternal,
  nativeBrowserCreateOrNavigate,
  nativeBrowserResize,
  nativeBrowserHide,
  nativeBrowserShow,
  nativeBrowserBack,
  nativeBrowserForward,
  nativeBrowserReload,
  nativeBrowserOnNavigated,
} from './modules/native-bridge';
import { workspaceManager } from './modules/workspace-manager';
import { sovereignTerminal } from './modules/sovereign-terminal';
import { renderMarkdown, attachMarkdownCopyHandlers } from './modules/markdown-renderer';
import { byoAgentService } from './modules/byo-agent-service';
import { gitProfileManager } from './modules/git-profile-manager';
import { renderNebulaOverlayView } from './modules/nebula-view';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// DOM Elements
const btnMainMenu = document.getElementById('btnMainMenu') as HTMLButtonElement;
const mainMegaMenu = document.getElementById('mainMegaMenu') as HTMLElement;
const tabItemsWrapper = document.getElementById('tabItemsWrapper') as HTMLElement;
const workspacesBar = document.getElementById('workspacesBar') as HTMLElement;
const btnTabsMenu = document.getElementById('btnTabsMenu') as HTMLButtonElement;
const tabsMegaMenu = document.getElementById('tabsMegaMenu') as HTMLElement;
const btnNewTab = document.getElementById('btnNewTab') as HTMLButtonElement | null;

// Toolbar Elements
const btnBack = document.getElementById('btnBack') as HTMLButtonElement;
const btnForward = document.getElementById('btnForward') as HTMLButtonElement;
const btnReload = document.getElementById('btnReload') as HTMLButtonElement;
const omniboxForm = document.getElementById('omniboxForm') as HTMLFormElement;
const omniboxInput = document.getElementById('omniboxInput') as HTMLInputElement;
const btnOmniboxWizard = document.getElementById('btnOmniboxWizard') as HTMLButtonElement;
const securityBadge = document.getElementById('securityBadge') as HTMLElement;
const viewportContainer = document.getElementById('viewportContainer') as HTMLElement;

// Terminal Footer Elements
const terminalFooter = document.getElementById('terminalFooter') as HTMLElement;
const terminalFooterHeader = document.getElementById('terminalFooterHeader') as HTMLElement;
const btnTermToggle = document.getElementById('btnTermToggle') as HTMLButtonElement;
const btnTermMaximize = document.getElementById('btnTermMaximize') as HTMLButtonElement;
const btnTermClear = document.getElementById('btnTermClear') as HTMLButtonElement;
const terminalFooterOutput = document.getElementById('terminalFooterOutput') as HTMLElement;
const terminalFooterForm = document.getElementById('terminalFooterForm') as HTMLFormElement;
const terminalFooterInput = document.getElementById('terminalFooterInput') as HTMLInputElement;
const termFooterWsLabel = document.getElementById('termFooterWsLabel') as HTMLElement;

// Navigation Side-Panel & Resizer
const navSidePanel = document.getElementById('navSidePanel') as HTMLElement;
const sidePanelResizer = document.getElementById('sidePanelResizer') as HTMLElement;
const btnToggleSidePanel = document.getElementById('btnToggleSidePanel') as HTMLButtonElement;

// Drawers
const matrixDrawer = document.getElementById('matrixDrawer') as HTMLElement;
const ledgerDrawer = document.getElementById('ledgerDrawer') as HTMLElement;
const wasmDrawer = document.getElementById('wasmDrawer') as HTMLElement;
const cardStudioDrawer = document.getElementById('cardStudioDrawer') as HTMLElement;

const btnToggleMatrix = document.getElementById('btnToggleMatrix') as HTMLButtonElement;
const btnMatrixChannelDropdown = document.getElementById('btnMatrixChannelDropdown') as HTMLButtonElement | null;
const matrixChannelDropdownMenu = document.getElementById('matrixChannelDropdownMenu') as HTMLElement | null;
const btnMatrixExpandCenter = document.getElementById('btnMatrixExpandCenter') as HTMLButtonElement | null;
const btnToggleLedger = document.getElementById('btnToggleLedger') as HTMLButtonElement;
const btnToggleWasm = document.getElementById('btnToggleWasm') as HTMLButtonElement;

const btnCloseMatrix = document.getElementById('btnCloseMatrix') as HTMLButtonElement;
const btnCloseLedger = document.getElementById('btnCloseLedger') as HTMLButtonElement;
const btnCloseWasm = document.getElementById('btnCloseWasm') as HTMLButtonElement;
const btnCloseCardStudio = document.getElementById('btnCloseCardStudio') as HTMLButtonElement;
const cardStudioHeaderTitle = document.getElementById('cardStudioHeaderTitle') as HTMLElement;
const cardStudioBody = document.getElementById('cardStudioBody') as HTMLElement;

// Matrix Elements
const chatTimeline = document.getElementById('chatTimeline') as HTMLElement;
const chatForm = document.getElementById('chatForm') as HTMLFormElement;
const chatInput = document.getElementById('chatInput') as HTMLInputElement;

// Ledger & WASM Elements
const ledgerTimeline = document.getElementById('ledgerTimeline') as HTMLElement;
const wasmModuleList = document.getElementById('wasmModuleList') as HTMLElement;

// Mobile Nav
const mNavHome = document.getElementById('mNavHome') as HTMLButtonElement;
const mNavTabs = document.getElementById('mNavTabs') as HTMLButtonElement;
const mNavMatrix = document.getElementById('mNavMatrix') as HTMLButtonElement;
const mNavLedger = document.getElementById('mNavLedger') as HTMLButtonElement;
const mTabCount = document.getElementById('mTabCount') as HTMLElement;

// Global Navigation Bridge: Captures cross-origin link clicks and form submits from proxy iframe
window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'mesh:navigate' && typeof event.data.url === 'string') {
    tabManager.navigateActiveTab(event.data.url);
  }
});

// ==============================================================================
// Tab Strip & Viewport Synchronization
// ==============================================================================

function getTabIcon(url: string): string {
  if (url === 'mesh://home') return '🏠';
  if (url === 'mesh://wizard' || url === 'mesh://setup') return '🧙';
  if (url === 'mesh://studio' || url === 'mesh://neovim' || url === 'mesh://git') return '⌨️';
  if (url === 'mesh://trust' || url === 'mesh://pki' || url === 'mesh://openbao') return '🔐';
  if (url === 'mesh://fs') return '📂';
  if (url === 'mesh://domfs' || url === 'mesh://devtools') return '🛠️';
  if (url === 'mesh://terminal') return '💻';
  if (url === 'mesh://pkg') return '📦';
  if (url === 'mesh://js') return '⚡';
  if (url === 'mesh://wasm' || url === 'mesh://wasm-build') return '⚙️';
  if (url === 'mesh://matrix') return '💬';
  if (url === 'mesh://ledger') return '📜';
  if (url === 'mesh://nebula' || url === 'mesh://vpn' || url === 'mesh://overlay') return '🌌';
  return '🌐';
}

function renderTabs(tabs: Tab[], _activeId: string) {
  // Tabs do not appear on the top menu bar; all tabs are housed in the Tabs Mega-Menu
  if (tabItemsWrapper) {
    tabItemsWrapper.innerHTML = '';
  }

  // Update Tabs Mega-Menu count badge on top bar
  const topTabsBadge = document.getElementById('topTabsCountBadge');
  if (topTabsBadge) {
    topTabsBadge.textContent = String(tabs.length);
  }
  if (btnTabsMenu) {
    btnTabsMenu.title = `Tabs (${tabs.length} active) — Click to view session manager`;
  }

  // If Tabs Mega-Menu is open, re-render it reactively
  if (tabsMegaMenu && (tabsMegaMenu.classList.contains('open') || tabsMegaMenu.style.display === 'flex')) {
    renderTabsMegaMenu();
  }

  // Render the Workspaces Switcher in the center
  renderWorkspacesBar();

  // Update mobile tab count
  if (mTabCount) {
    mTabCount.textContent = String(tabs.length);
  }

  // Update active tab viewport & omnibox
  const activeTab = tabManager.getActiveTab();
  if (activeTab) {
    renderActiveTab(activeTab);
  }
}

// ==============================================================================
// Desktop Workspaces Switcher (Center Bar)
// ==============================================================================

function renderWorkspacesBar() {
  if (!workspacesBar) return;
  const workspaces = workspaceManager.getWorkspaces();
  const activeWsId = workspaceManager.getActiveWorkspaceId();

  workspacesBar.innerHTML = '';
  workspaces.forEach((ws) => {
    const pill = document.createElement('button');
    pill.className = `workspace-pill ${ws.id === activeWsId ? 'active' : ''}`;
    pill.title = `${ws.name}: ${ws.description}`;
    pill.innerHTML = `
      <span class="ws-pill-icon">${ws.icon}</span>
      <span class="ws-pill-name">${ws.name}</span>
    `;

    pill.addEventListener('click', () => {
      workspaceManager.setActiveWorkspace(ws.id);
      if (termFooterWsLabel) {
        termFooterWsLabel.textContent = `📂 ${ws.id}`;
      }
      const wsTabs = tabManager.getTabsForWorkspace(ws.id);
      if (wsTabs.length > 0) {
        tabManager.activateTab(wsTabs[0].id);
      } else {
        if (ws.id === 'ws-dev') tabManager.createTab('mesh://studio', 'Code Studio (Neovim & Git)', true, ws.id);
        else if (ws.id === 'ws-security') tabManager.createTab('mesh://trust', 'Trust Manager', true, ws.id);
        else if (ws.id === 'ws-web') tabManager.createTab('https://www.google.com', 'Google Search', true, ws.id);
        else if (ws.id === 'ws-swarm') tabManager.createTab('mesh://matrix', 'Matrix Mesh Bridge', true, ws.id);
        else tabManager.createTab('mesh://home', 'Mesh Home', true, ws.id);
      }
      renderTabs(tabManager.getTabs(), tabManager.getActiveTabId());
    });

    workspacesBar.appendChild(pill);
  });

  // Add "+" Workspace Button
  const addBtn = document.createElement('button');
  addBtn.className = 'workspace-add-btn';
  addBtn.title = 'Create New Sovereign Workspace';
  addBtn.textContent = '+';
  addBtn.addEventListener('click', () => {
    const name = prompt('Enter new workspace name:', `Workspace ${workspaces.length + 1}`);
    if (name && name.trim()) {
      const newWs = workspaceManager.createWorkspace(name.trim(), '💻');
      tabManager.createTab('mesh://home', `${name} Home`, true, newWs.id);
      renderTabs(tabManager.getTabs(), tabManager.getActiveTabId());
    }
  });
  workspacesBar.appendChild(addBtn);
}

// ==============================================================================
// Main Menu (Mega-Menu) with 3-Lane Host-FS Browser & DOM-FS Inspector
// ==============================================================================

let megaHostFsSelectedDir = 'src';
let megaHostFsSelectedFile = '';
let megaSubTab: 'hostfs' | 'domfs' = 'hostfs';

function openMainMenu(): void {
  closeTabsMenu();
  if (!mainMegaMenu) return;
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserHide();
  }
  mainMegaMenu.classList.add('open');
  mainMegaMenu.style.display = 'flex';
  btnMainMenu?.setAttribute('aria-expanded', 'true');
  renderMainMegaMenu();
}

function closeMainMenu(): void {
  if (!mainMegaMenu) return;
  mainMegaMenu.classList.remove('open');
  mainMegaMenu.style.display = 'none';
  btnMainMenu?.setAttribute('aria-expanded', 'false');
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserShow();
  }
}

function toggleMainMenu(): void {
  if (mainMegaMenu && (mainMegaMenu.classList.contains('open') || mainMegaMenu.style.display === 'flex' || mainMegaMenu.style.display === 'block')) {
    closeMainMenu();
  } else {
    openMainMenu();
  }
}

function openTabsMenu(): void {
  closeMainMenu();
  if (!tabsMegaMenu) return;
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserHide();
  }
  tabsMegaMenu.classList.add('open');
  tabsMegaMenu.style.display = 'flex';
  btnTabsMenu?.setAttribute('aria-expanded', 'true');
  renderTabsMegaMenu();
}

function closeTabsMenu(): void {
  if (!tabsMegaMenu) return;
  tabsMegaMenu.classList.remove('open');
  tabsMegaMenu.style.display = 'none';
  btnTabsMenu?.setAttribute('aria-expanded', 'false');
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserShow();
  }
}

function toggleTabsMenu(): void {
  if (tabsMegaMenu && (tabsMegaMenu.classList.contains('open') || tabsMegaMenu.style.display === 'flex' || tabsMegaMenu.style.display === 'block')) {
    closeTabsMenu();
  } else {
    openTabsMenu();
  }
}

function renderMainMegaMenu(): void {
  if (!mainMegaMenu) return;

  const rootListing = hostFS.getCachedListing('.') || hostFS.getCurrentListing() || { directories: [], files: [], currentPath: '.' };
  const dirListing = hostFS.getCachedListing(megaHostFsSelectedDir) || { directories: [], files: [], currentPath: megaHostFsSelectedDir };

  // Background non-blocking load to keep cache fresh without freezing the UI
  void (async () => {
    try {
      let updated = false;
      if (!hostFS.getCachedListing('.')) {
        await hostFS.ensureDirectoryLoaded('.');
        updated = true;
      }
      if (!hostFS.getCachedListing(megaHostFsSelectedDir)) {
        await hostFS.ensureDirectoryLoaded(megaHostFsSelectedDir);
        updated = true;
      }
      if (updated && (mainMegaMenu.classList.contains('open') || mainMegaMenu.style.display === 'flex')) {
        renderMainMegaMenu();
      }
    } catch (err) {
      console.warn('Background HostFS cache load notice:', err);
    }
  })();

  const rootDirs = rootListing.directories || [];
  const rootFiles = rootListing.files || [];
  const subDirs = dirListing.directories || [];
  const subFiles = dirListing.files || [];
  const domDirs = (domFS.listDirectory('/').directories || []);

  mainMegaMenu.innerHTML = `
    <div class="mega-menu-shell">
      <div class="mega-menu-header">
        <div class="mega-title-group">
          <span class="mega-icon">🚀</span>
          <div>
            <div class="mega-title">Sovereign Substrate — Main Menu</div>
            <div class="mega-subtitle">Direct access to mesh applications, 3-lane host filesystem, and DOM-FS</div>
          </div>
        </div>
        <div class="mega-header-controls">
          <button type="button" class="mega-tab-pill ${megaSubTab === 'hostfs' ? 'active' : ''}" id="btnMegaTabHostFs">📂 Host-FS (3-Lane)</button>
          <button type="button" class="mega-tab-pill ${megaSubTab === 'domfs' ? 'active' : ''}" id="btnMegaTabDomFs">📁 DOM-FS Live Nodes</button>
          <button type="button" class="mega-close-btn" id="btnMegaClose">✕</button>
        </div>
      </div>

      <div class="mega-menu-grid">
        <!-- Lane 1: Core Sovereign Applications & Quick Launch -->
        <div class="mega-lane mega-lane-apps">
          <div class="mega-lane-title">Core Applications & Navigation</div>
          <div class="mega-app-list">
            <div class="mega-app-item" data-mega-open="mesh://home">
              <span class="mega-app-icon">🏠</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Mesh Home</span>
                <span class="mega-app-desc">Unified hub and substrate overview</span>
              </div>
            </div>
            <div class="mega-app-item highlight" data-mega-open="mesh://wizard">
              <span class="mega-app-icon">🧙</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Configuration Wizard</span>
                <span class="mega-app-desc">Automated OpenBao, Matrix & CA onboarding</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://trust">
              <span class="mega-app-icon">🔐</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Trust Manager</span>
                <span class="mega-app-desc">OpenBao KV-v2 vault & Ed25519 PKI</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://studio">
              <span class="mega-app-icon">⌨️</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Code Studio</span>
                <span class="mega-app-desc">Baked Neovim & local Git workspace</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="https://www.google.com">
              <span class="mega-app-icon">🌐</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Web Gateway (Google)</span>
                <span class="mega-app-desc">Native web proxy browser</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://domfs">
              <span class="mega-app-icon">🛠️</span>
              <div class="mega-app-info">
                <span class="mega-app-name">DevTools & DOM-FS</span>
                <span class="mega-app-desc">Live tree inspector & REPL</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://terminal">
              <span class="mega-app-icon">💻</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Sovereign Terminal</span>
                <span class="mega-app-desc">Common developer shell CLI</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://wasm">
              <span class="mega-app-icon">⚙️</span>
              <div class="mega-app-info">
                <span class="mega-app-name">WASM Compiler</span>
                <span class="mega-app-desc">WebAssembly runtime & WAT compiler</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://matrix">
              <span class="mega-app-icon">💬</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Matrix Home Room</span>
                <span class="mega-app-desc">Agent swarm command & chat</span>
              </div>
            </div>
            <div class="mega-app-item" data-mega-open="mesh://ledger">
              <span class="mega-app-icon">📜</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Ledger</span>
                <span class="mega-app-desc">CloudEvents v1.0 provenance stream</span>
              </div>
            </div>
            <div class="mega-app-item highlight" data-mega-open="mesh://nebula">
              <span class="mega-app-icon">🌌</span>
              <div class="mega-app-info">
                <span class="mega-app-name">Nebula Overlay Mesh</span>
                <span class="mega-app-desc">slackhq/nebula Go P2P encrypted VPN</span>
              </div>
            </div>
          </div>
        </div>

        ${megaSubTab === 'hostfs' ? `
          <!-- Lane 2 & 3: Three-Lane Host-FS Miller Columns -->
          <div class="mega-lane mega-lane-miller">
            <div class="mega-lane-title">
              <span>Three-Lane Host-FS Browser</span>
              <span class="domfs-tag-badge">workspace:/</span>
            </div>

            <div class="miller-columns-container">
              <!-- Miller Column 1: Root Directories -->
              <div class="miller-col">
                <div class="miller-col-header">Root Folders</div>
                <div class="miller-col-items">
                  <div class="miller-item dir ${megaHostFsSelectedDir === '.' ? 'selected' : ''}" data-mega-col1-dir=".">
                    <span>📁</span> <span>. (Root)</span>
                  </div>
                  ${rootDirs.map((d) => `
                    <div class="miller-item dir ${megaHostFsSelectedDir === d.path ? 'selected' : ''}" data-mega-col1-dir="${d.path}">
                      <span>📁</span> <span>${escapeHtml(d.name)}</span>
                    </div>
                  `).join('')}
                  ${rootFiles.map((f) => `
                    <div class="miller-item file ${megaHostFsSelectedFile === f.path ? 'selected' : ''}" data-mega-col-file="${f.path}">
                      <span>📄</span> <span>${escapeHtml(f.name)}</span>
                    </div>
                  `).join('')}
                </div>
              </div>

              <!-- Miller Column 2: Sub-Folder Contents -->
              <div class="miller-col">
                <div class="miller-col-header">${escapeHtml(megaHostFsSelectedDir)}</div>
                <div class="miller-col-items">
                  ${subDirs.map((d) => `
                    <div class="miller-item dir" data-mega-col2-dir="${d.path}">
                      <span>📁</span> <span>${escapeHtml(d.name)}</span>
                    </div>
                  `).join('')}
                  ${subFiles.map((f) => `
                    <div class="miller-item file ${megaHostFsSelectedFile === f.path ? 'selected' : ''}" data-mega-col-file="${f.path}">
                      <span>📄</span> <span>${escapeHtml(f.name)}</span>
                      <span class="miller-size-badge">${f.size > 1024 ? Math.round(f.size / 1024) + 'K' : f.size + 'B'}</span>
                    </div>
                  `).join('')}
                  ${subDirs.length === 0 && subFiles.length === 0 ? `
                    <div class="miller-empty">No items in directory</div>
                  ` : ''}
                </div>
              </div>

              <!-- Miller Column 3: Quick Inspection Preview & Neovim Jump -->
              <div class="miller-col miller-preview-col">
                <div class="miller-col-header">Inspection & Action</div>
                <div class="miller-preview-body">
                  ${megaHostFsSelectedFile ? `
                    <div class="miller-file-details">
                      <div class="miller-file-title">📄 ${escapeHtml(megaHostFsSelectedFile)}</div>
                      <div class="miller-file-meta">Local Host Substrate File</div>
                      <div class="miller-code-snippet">
                        <code>${escapeHtml(hostFS.getSelectedFileContent().slice(0, 400)) || '// Select to inspect'}...</code>
                      </div>
                      <div class="miller-actions-row">
                        <button type="button" class="primary-btn" id="btnMegaOpenNeovim" style="padding: 4px 10px; font-size: 0.74rem;">⌨️ Open in Neovim</button>
                        <button type="button" class="studio-action-btn" id="btnMegaOpenLsp" style="padding: 4px 10px; font-size: 0.74rem; width:auto;">📂 Open in Host-FS</button>
                      </div>
                    </div>
                  ` : `
                    <div class="miller-empty" style="padding: 24px 12px;">
                      <span style="font-size:1.8rem; margin-bottom:8px;">🔍</span>
                      <span>Select any file in Column 1 or 2 to view instant preview and jump to Neovim.</span>
                    </div>
                  `}
                </div>
              </div>
            </div>
          </div>
        ` : `
          <!-- DOM-FS Live Nodes Preview -->
          <div class="mega-lane mega-lane-domfs">
            <div class="mega-lane-title">
              <span>DOM-FS Live Hierarchy Inspector</span>
              <span class="domfs-tag-badge">dom:/</span>
            </div>
            <div class="mega-domfs-container">
              <div class="mega-domfs-list">
                ${domDirs.map((d) => `
                  <div class="mega-domfs-row" data-mega-dom-path="${d.path}">
                    <span>📁</span> <strong>${escapeHtml(d.name)}</strong> <span class="domfs-tag-badge">node</span>
                  </div>
                `).join('')}
              </div>
              <div class="mega-domfs-hint">
                Click any DOM node to inspect and modify live in Sovereign DevTools.
              </div>
            </div>
          </div>
        `}
      </div>
    </div>
  `;

  // Attach Mega-Menu Events
  mainMegaMenu.querySelectorAll('[data-mega-open]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const url = el.getAttribute('data-mega-open')!;
      closeMainMenu();
      tabManager.createTab(url, undefined, true);
    });
  });

  mainMegaMenu.querySelectorAll('[data-mega-col1-dir]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      megaHostFsSelectedDir = el.getAttribute('data-mega-col1-dir')!;
      await hostFS.loadDirectory(megaHostFsSelectedDir);
      renderMainMegaMenu();
    });
  });

  mainMegaMenu.querySelectorAll('[data-mega-col2-dir]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      megaHostFsSelectedDir = el.getAttribute('data-mega-col2-dir')!;
      await hostFS.loadDirectory(megaHostFsSelectedDir);
      renderMainMegaMenu();
    });
  });

  mainMegaMenu.querySelectorAll('[data-mega-col-file]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const filePath = el.getAttribute('data-mega-col-file')!;
      megaHostFsSelectedFile = filePath;
      await hostFS.openFile(filePath);
      renderMainMegaMenu();
    });
  });

  mainMegaMenu.querySelectorAll('[data-mega-dom-path]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const domPath = el.getAttribute('data-mega-dom-path');
      if (domPath) {
        closeMainMenu();
        devToolsPanel.setOpen(true);
        devToolsPanel.setActiveTab('domfs');
        devToolsPanel.setSelectedDomPath(domPath);
        renderDevToolsPanel(navSidePanel);
      }
    });
  });

  mainMegaMenu.querySelector('#btnMegaOpenNeovim')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (megaHostFsSelectedFile) {
      codeStudio.createNewFile(megaHostFsSelectedFile, hostFS.getSelectedFileContent());
      closeMainMenu();
      tabManager.createTab('mesh://studio', 'Sovereign Code Studio (Neovim & Git)', true);
    }
  });

  mainMegaMenu.querySelector('#btnMegaOpenLsp')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMainMenu();
    devToolsPanel.setOpen(true);
    devToolsPanel.setActiveTab('hostfs');
    renderDevToolsPanel(navSidePanel);
  });

  mainMegaMenu.querySelector('#btnMegaTabHostFs')?.addEventListener('click', (e) => {
    e.stopPropagation();
    megaSubTab = 'hostfs';
    renderMainMegaMenu();
  });

  mainMegaMenu.querySelector('#btnMegaTabDomFs')?.addEventListener('click', (e) => {
    e.stopPropagation();
    megaSubTab = 'domfs';
    renderMainMegaMenu();
  });

  mainMegaMenu.querySelector('#btnMegaClose')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMainMenu();
  });
}

// ==============================================================================
// Tabs Mega-Menu (Right Top Menu Bar)
// ==============================================================================

let tabsMegaSearchQuery = '';
let tabsMegaWorkspaceFilter = 'all';

function renderTabsMegaMenu(): void {
  if (!tabsMegaMenu) return;
  const allTabs = tabManager.getTabs();
  const activeId = tabManager.getActiveTabId();
  const workspaces = workspaceManager.getWorkspaces();

  // Filter tabs by workspace filter
  const wsFilteredTabs = tabsMegaWorkspaceFilter === 'all'
    ? allTabs
    : allTabs.filter((t) => (t.workspaceId || 'ws-dev') === tabsMegaWorkspaceFilter);

  // Filter tabs by search query
  const query = tabsMegaSearchQuery.toLowerCase().trim();
  const filteredTabs = query
    ? wsFilteredTabs.filter((t) => t.title.toLowerCase().includes(query) || t.url.toLowerCase().includes(query))
    : wsFilteredTabs;

  const sovereignTabs = filteredTabs.filter((t) => t.url.startsWith('mesh://trust') || t.url.startsWith('mesh://studio') || t.url.startsWith('mesh://wizard') || t.url.startsWith('mesh://home'));
  const webTabs = filteredTabs.filter((t) => t.url.startsWith('http://') || t.url.startsWith('https://'));
  const systemTabs = filteredTabs.filter((t) => !sovereignTabs.includes(t) && !webTabs.includes(t));

  const renderTabRow = (t: Tab) => {
    const ws = workspaces.find((w) => w.id === t.workspaceId);
    return `
      <div class="tabs-menu-row ${t.id === activeId ? 'active' : ''}" data-tab-select="${t.id}">
        <span style="font-size: 0.85rem;">${getTabIcon(t.url)}</span>
        <span class="tabs-menu-row-title" title="${escapeHtml(t.url)}">${escapeHtml(t.title)}</span>
        <div class="tabs-row-meta">
          ${ws ? `<span class="tab-ws-tag" title="Workspace: ${escapeHtml(ws.name)}">${ws.icon} ${escapeHtml(ws.name)}</span>` : ''}
          <button type="button" class="tab-demote-btn" data-tab-demote="${t.id}" title="Demote to Left-Side Panel (LSP)">↘</button>
          <button type="button" class="tab-close-btn" data-tab-close="${t.id}" title="Close Tab">✕</button>
        </div>
      </div>
    `;
  };

  tabsMegaMenu.innerHTML = `
    <div class="tabs-mega-shell">
      <div class="tabs-mega-header">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:1.1rem;">📑</span>
          <div>
            <div style="font-weight:700; font-size:0.86rem; color:var(--fg-strong);">Tabs & Session Manager</div>
            <div style="font-size:0.68rem; color:var(--fg-dim);">${allTabs.length} open tab${allTabs.length === 1 ? '' : 's'} across workspaces</div>
          </div>
        </div>
        <button type="button" class="mega-close-btn" id="btnTabsMegaClose">✕</button>
      </div>

      <!-- Quick Filter Search Input -->
      <div style="padding: 6px 12px; background: rgba(0,0,0,0.25); border-bottom: 1px solid var(--line-subtle); display:flex; gap:6px;">
        <input
          type="text"
          id="tabsMegaSearchInput"
          placeholder="Filter tabs by title or URL..."
          value="${escapeHtml(tabsMegaSearchQuery)}"
          style="flex:1; background: var(--bg-surface); border: 1px solid var(--line-subtle); border-radius: var(--radius-xs); padding: 4px 8px; color: var(--fg-strong); font-size: 0.76rem; outline: none;"
        />
      </div>

      <!-- Workspace Filters Pills -->
      <div style="display: flex; gap: 4px; padding: 6px 12px; background: var(--bg-canvas); border-bottom: 1px solid var(--line-subtle); overflow-x: auto;">
        <button type="button" class="mega-tab-pill ${tabsMegaWorkspaceFilter === 'all' ? 'active' : ''}" data-tabs-ws="all" style="padding: 2px 8px; font-size: 0.68rem;">All (${allTabs.length})</button>
        ${workspaces.map((w) => {
          const count = allTabs.filter((t) => (t.workspaceId || 'ws-dev') === w.id).length;
          return `
            <button type="button" class="mega-tab-pill ${tabsMegaWorkspaceFilter === w.id ? 'active' : ''}" data-tabs-ws="${w.id}" style="padding: 2px 8px; font-size: 0.68rem;">
              ${w.icon} ${escapeHtml(w.name)} (${count})
            </button>
          `;
        }).join('')}
      </div>

      <div class="tabs-mega-body">
        <!-- Sovereign Services Folder -->
        <div class="tabs-group-section">
          <div class="tabs-group-title">📁 Sovereign Substrate (${sovereignTabs.length})</div>
          ${sovereignTabs.map(renderTabRow).join('')}
          ${sovereignTabs.length === 0 ? '<div class="tabs-empty-text">No matching substrate tabs</div>' : ''}
        </div>

        <!-- Web & Research Folder -->
        <div class="tabs-group-section">
          <div class="tabs-group-title">🌐 Web & Research (${webTabs.length})</div>
          ${webTabs.map(renderTabRow).join('')}
          ${webTabs.length === 0 ? '<div class="tabs-empty-text">No matching web tabs</div>' : ''}
        </div>

        <!-- System & Substrate Tooling Folder -->
        <div class="tabs-group-section">
          <div class="tabs-group-title">⚙️ System & DevTools (${systemTabs.length})</div>
          ${systemTabs.map(renderTabRow).join('')}
          ${systemTabs.length === 0 ? '<div class="tabs-empty-text">No matching system tabs</div>' : ''}
        </div>
      </div>

      <div class="tabs-mega-footer">
        <button type="button" class="primary-btn" id="btnTabsNew" style="padding:4px 10px; font-size:0.74rem;">➕ New Tab</button>
        <button type="button" class="studio-action-btn" id="btnTabsExport" style="padding:4px 10px; font-size:0.74rem; width:auto;">📥 Export Session</button>
      </div>
    </div>
  `;

  // Attach search filter listener
  const searchInput = tabsMegaMenu.querySelector('#tabsMegaSearchInput') as HTMLInputElement | null;
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      tabsMegaSearchQuery = searchInput.value;
      renderTabsMegaMenu();
      const updatedInput = tabsMegaMenu.querySelector('#tabsMegaSearchInput') as HTMLInputElement | null;
      if (updatedInput) {
        updatedInput.focus();
        updatedInput.setSelectionRange(updatedInput.value.length, updatedInput.value.length);
      }
    });
  }

  // Attach workspace filter pills
  tabsMegaMenu.querySelectorAll('[data-tabs-ws]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      tabsMegaWorkspaceFilter = el.getAttribute('data-tabs-ws') || 'all';
      renderTabsMegaMenu();
    });
  });

  // Tab activation
  tabsMegaMenu.querySelectorAll('[data-tab-select]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.tab-close-btn') || target.closest('.tab-demote-btn')) return;
      e.stopPropagation();
      const id = el.getAttribute('data-tab-select')!;
      const targetTab = allTabs.find((t) => t.id === id);
      if (targetTab && targetTab.workspaceId) {
        workspaceManager.setActiveWorkspace(targetTab.workspaceId);
        if (termFooterWsLabel) {
          termFooterWsLabel.textContent = `📂 ${targetTab.workspaceId}`;
        }
      }
      tabManager.activateTab(id);
      closeTabsMenu();
    });
  });

  // Demote to Left-Side Panel (LSP)
  tabsMegaMenu.querySelectorAll('[data-tab-demote]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-tab-demote')!;
      const tabToDemote = allTabs.find((t) => t.id === id);
      if (tabToDemote) {
        devToolsPanel.setOpen(true);
        if (tabToDemote.url === 'mesh://fs') devToolsPanel.setActiveTab('hostfs');
        else if (tabToDemote.url === 'mesh://domfs') devToolsPanel.setActiveTab('domfs');
        else if (tabToDemote.url === 'mesh://matrix') devToolsPanel.setActiveTab('matrix');
        else if (tabToDemote.url === 'mesh://ledger') devToolsPanel.setActiveTab('ledger');
        renderDevToolsPanel(navSidePanel);
        tabManager.closeTab(id);
        renderTabsMegaMenu();
      }
    });
  });

  // Tab close
  tabsMegaMenu.querySelectorAll('[data-tab-close]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-tab-close')!;
      tabManager.closeTab(id);
      renderTabsMegaMenu();
    });
  });

  // New tab
  tabsMegaMenu.querySelector('#btnTabsNew')?.addEventListener('click', (e) => {
    e.stopPropagation();
    tabManager.createTab('mesh://home');
    closeTabsMenu();
  });

  // Export session
  tabsMegaMenu.querySelector('#btnTabsExport')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const data = JSON.stringify(tabManager.getTabs(), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mesh-tabs-session-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Close mega-menu
  tabsMegaMenu.querySelector('#btnTabsMegaClose')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTabsMenu();
  });
}

// ==============================================================================
// Terminal Footer Orchestration
// ==============================================================================

function renderTerminalFooterOutput() {
  if (!terminalFooterOutput) return;
  const lines = sovereignTerminal.getLines();
  terminalFooterOutput.innerHTML = '';

  lines.forEach((l) => {
    const row = document.createElement('div');
    row.className = `term-line ${l.type}`;
    if (l.type === 'input') {
      row.innerHTML = `<span class="term-prompt-marker">❯</span> <span class="term-input-text">${escapeHtml(l.content)}</span>`;
    } else if (l.type === 'error') {
      row.innerHTML = `<span class="term-err-badge">ERROR</span> <span class="term-err-text">${escapeHtml(l.content)}</span>`;
    } else if (l.type === 'success') {
      row.innerHTML = `<span class="term-ok-badge">OK</span> <span class="term-ok-text">${escapeHtml(l.content)}</span>`;
    } else {
      row.innerHTML = `<span class="term-output-text">${escapeHtml(l.content)}</span>`;
    }
    terminalFooterOutput.appendChild(row);
  });

  terminalFooterOutput.scrollTop = terminalFooterOutput.scrollHeight;
}

function toggleTerminalFooter() {
  if (!terminalFooter) return;
  if (terminalFooter.classList.contains('collapsed')) {
    terminalFooter.classList.remove('collapsed');
    terminalFooter.classList.add('expanded');
    if (btnTermToggle) btnTermToggle.textContent = '▼ Collapse';
    renderTerminalFooterOutput();
    terminalFooterInput?.focus();
  } else {
    terminalFooter.classList.remove('expanded', 'maximized');
    terminalFooter.classList.add('collapsed');
    if (btnTermToggle) btnTermToggle.textContent = '▲ Expand';
    if (btnTermMaximize) btnTermMaximize.textContent = '🗖 Maximize';
  }
}

function renderActiveTab(tab: Tab) {
  omniboxInput.value = tab.displayUrl;

  // Update security badge
  securityBadge.className = `security-badge ${tab.securityType}`;
  securityBadge.textContent = tab.securityType.toUpperCase();

  // Update navigation buttons
  btnBack.disabled = !tabManager.canGoBack();
  btnForward.disabled = !tabManager.canGoForward();

  // If leaving external web, hide native child webview
  if (!tab.url.startsWith('http://') && !tab.url.startsWith('https://')) {
    nativeBrowserHide();
  }

  // Render viewport content
  viewportContainer.innerHTML = '';

  if (tab.url === 'mesh://home') {
    viewportContainer.appendChild(renderHomePortal());
  } else if (tab.url === 'mesh://wizard' || tab.url === 'mesh://setup') {
    viewportContainer.appendChild(renderConfigWizardView());
  } else if (tab.url === 'mesh://playground') {
    viewportContainer.appendChild(renderPlaygroundView());
  } else if (tab.url === 'mesh://studio' || tab.url === 'mesh://neovim' || tab.url === 'mesh://git') {
    viewportContainer.appendChild(renderStudioView());
  } else if (tab.url === 'mesh://trust' || tab.url === 'mesh://pki' || tab.url === 'mesh://openbao') {
    viewportContainer.appendChild(renderTrustManagerView());
  } else if (tab.url === 'mesh://fs') {
    viewportContainer.appendChild(renderHostFsWorkspaceView());
  } else if (tab.url === 'mesh://devtools' || tab.url === 'mesh://domfs' || tab.url === 'mesh://terminal' || tab.url === 'mesh://pkg' || tab.url === 'mesh://js' || tab.url === 'mesh://wasm-build') {
    devToolsPanel.setOpen(true);
    if (tab.url === 'mesh://domfs') devToolsPanel.setActiveTab('domfs');
    if (tab.url === 'mesh://terminal') devToolsPanel.setActiveTab('terminal');
    if (tab.url === 'mesh://pkg') devToolsPanel.setActiveTab('packages');
    if (tab.url === 'mesh://js') devToolsPanel.setActiveTab('jsrepl');
    if (tab.url === 'mesh://wasm-build') devToolsPanel.setActiveTab('wasm');
    renderDevToolsPanel(navSidePanel);
    viewportContainer.appendChild(renderHomePortal());
  } else if (tab.url === 'mesh://ledger') {
    closeAllDrawers();
    viewportContainer.appendChild(renderLedgerView());
  } else if (tab.url === 'mesh://matrix') {
    closeAllDrawers();
    viewportContainer.appendChild(renderMatrixCenterView());
  } else if (tab.url === 'mesh://nebula' || tab.url === 'mesh://vpn' || tab.url === 'mesh://overlay') {
    closeAllDrawers();
    viewportContainer.appendChild(renderNebulaOverlayView());
  } else if (tab.url === 'mesh://factory') {
    closeAllDrawers();
    viewportContainer.appendChild(renderFactoryView());
  } else if (tab.url === 'mesh://wasm') {
    openDrawer(wasmDrawer, btnToggleWasm);
  } else {
    // External web content rendered via Tauri 2.0 Native Child Multi-Webview
    viewportContainer.appendChild(renderExternalWebView(tab));
  }
}

function renderExternalWebView(tab: Tab): HTMLElement {
  const container = document.createElement('div');
  container.className = 'external-web-shell';

  container.innerHTML = `
    <div class="external-web-topbar">
      <div style="display: flex; align-items: center; gap: 8px; flex: 1; overflow: hidden;">
        <span class="security-badge ${tab.securityType}">${tab.securityType.toUpperCase()}</span>
        <span class="external-web-url" title="${tab.url}">${tab.url}</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <button type="button" class="studio-action-btn" id="btnWebBackTab" title="Navigate Back" style="font-size: 0.74rem; padding: 4px 8px;">◀ Back</button>
        <button type="button" class="studio-action-btn" id="btnWebForwardTab" title="Navigate Forward" style="font-size: 0.74rem; padding: 4px 8px;">▶ Forward</button>
        <button type="button" class="studio-action-btn" id="btnWebReloadTab" title="Reload page" style="font-size: 0.74rem; padding: 4px 8px;">🔄 Reload</button>
        <button type="button" class="studio-action-btn" id="btnWebInspectDom" title="Inspect DOM in DOM-FS" style="font-size: 0.74rem; padding: 4px 8px;">📁 DOM-FS</button>
        <button type="button" class="primary-btn" id="btnWebOpenExt" title="Open in default system browser" style="font-size: 0.74rem; padding: 4px 10px;">🌐 Dedicated OS Window</button>
      </div>
    </div>

    <div class="external-web-viewport" id="childWebviewSlot" style="flex: 1; width: 100%; position: relative; background: #0c1017;">
      <div class="external-web-loading" id="webLoadingIndicator" style="display: flex; position: absolute; inset: 0; align-items: center; justify-content: center; flex-direction: column; z-index: 1;">
        <div class="web-spinner"></div>
        <div style="font-weight: 600; font-size: 0.88rem; color: var(--fg-strong); margin-top: 10px;">Attaching Native Multi-Webview...</div>
        <div style="font-size: 0.76rem; color: var(--accent-cyan); font-family: var(--font-mono); margin-top: 4px;">${tab.url}</div>
      </div>
    </div>
  `;

  const slot = container.querySelector('#childWebviewSlot') as HTMLElement;
  const loading = container.querySelector('#webLoadingIndicator') as HTMLElement;

  const syncGeometry = () => {
    if (!slot) return;
    const rect = slot.getBoundingClientRect();
    if (rect.width > 20 && rect.height > 20) {
      nativeBrowserCreateOrNavigate(tab.url, rect.left, rect.top, rect.width, rect.height)
        .then(() => {
          if (loading) loading.style.display = 'none';
        })
        .catch((err) => {
          console.warn('Native browser error:', err);
        });
      nativeBrowserShow();
    }
  };

  requestAnimationFrame(() => {
    syncGeometry();
    setTimeout(syncGeometry, 100);
    setTimeout(syncGeometry, 300);
  });

  const ro = new ResizeObserver(() => {
    const rect = slot.getBoundingClientRect();
    if (rect.width > 20 && rect.height > 20) {
      nativeBrowserResize(rect.left, rect.top, rect.width, rect.height);
    }
  });
  ro.observe(slot);

  container.querySelector('#btnWebBackTab')?.addEventListener('click', () => {
    nativeBrowserBack();
  });
  container.querySelector('#btnWebForwardTab')?.addEventListener('click', () => {
    nativeBrowserForward();
  });
  container.querySelector('#btnWebReloadTab')?.addEventListener('click', () => {
    nativeBrowserReload();
  });
  container.querySelector('#btnWebOpenExt')?.addEventListener('click', () => {
    nativeOpenExternal(tab.url);
  });
  container.querySelector('#btnWebInspectDom')?.addEventListener('click', () => {
    devToolsPanel.setOpen(true);
    devToolsPanel.setActiveTab('domfs');
    renderDevToolsPanel(navSidePanel);
  });

  ledger.record({
    type: 'org.halfm.web.navigated',
    resource: tab.url,
    action: 'navigate_child_webview',
    participant: 'human',
    participantId: 'local-user',
    consentBasis: 'explicit_user_action',
    metadata: { url: tab.url },
  });

  return container;
}

function renderHomePortal(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'internal-view';

  const cards = cardManager.getCards();

  container.innerHTML = `
    <div class="hero-section">
      <h1 class="hero-title">Mesh Sovereign Portal</h1>
      <p class="hero-subtitle">
        Cross-platform substrate coordinating bounded participants (humans, agents, and homelab systems) under HAL-fm.
      </p>
    </div>

    ${!configWizard.isConfigured() ? `
      <div class="substrate-setup-banner">
        <div class="setup-banner-icon">🧙</div>
        <div class="setup-banner-content">
          <div class="setup-banner-title">Substrate Setup Recommended</div>
          <div class="setup-banner-text">
            Run the 5-step Configuration Wizard to initialize your participant keyring, OpenBao vault, Git workspace, and Matrix bridge.
          </div>
        </div>
        <div class="setup-banner-actions">
          <button type="button" class="primary-btn" id="btnLaunchWizardFromBanner">🧙 Launch Configuration Wizard</button>
        </div>
      </div>
    ` : ''}

    <div class="quick-links-grid" id="portalCardsGrid">
      ${cards.map((card) => `
        <div class="mesh-card" data-card-id="${card.id}">
          <div class="mesh-card-header">
            <div class="mesh-card-icon">${card.icon}</div>
            <div class="card-header-actions">
              <span class="security-badge ${card.badgeType}">${card.badgeText}</span>
              <button type="button" class="card-edit-btn" data-edit-id="${card.id}" title="Reconfigure card">✏️</button>
            </div>
          </div>
          <div class="mesh-card-title">${card.title}</div>
          <div class="mesh-card-desc">${card.description}</div>
        </div>
      `).join('')}

      <!-- Dedicated Card Studio & Configurator Card -->
      <div class="mesh-card config-card" id="cardStudioTrigger">
        <div class="mesh-card-header">
          <div class="mesh-card-icon" style="background: rgba(163, 113, 247, 0.15); color: var(--accent-purple);">⚙️</div>
          <span class="security-badge internal">STUDIO</span>
        </div>
        <div class="mesh-card-title">+ Add or Reconfigure Cards</div>
        <div class="mesh-card-desc">Create custom homelab endpoints, reorder existing cards, or modify actions right in the browser.</div>
      </div>
    </div>
  `;

  // Attach card execution clicks
  cards.forEach((card) => {
    const cardEl = container.querySelector(`[data-card-id="${card.id}"]`) as HTMLElement;
    const editBtn = container.querySelector(`[data-edit-id="${card.id}"]`) as HTMLElement;

    editBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardStudio(card);
    });

    cardEl?.addEventListener('click', () => {
      executeCardAction(card);
    });
  });

  // Attach trigger for configurator card
  container.querySelector('#cardStudioTrigger')?.addEventListener('click', () => {
    openCardStudio();
  });

  // Attach trigger for setup banner
  container.querySelector('#btnLaunchWizardFromBanner')?.addEventListener('click', () => {
    panelManager.promotePanel('wizard');
    tabManager.createTab('mesh://wizard', 'Substrate Configuration Wizard', true);
  });

  return container;
}

function executeCardAction(card: PortalCard) {
  switch (card.actionType) {
    case 'navigate':
      if (card.targetUrl) tabManager.navigateActiveTab(card.targetUrl);
      break;
    case 'new_tab':
      if (card.targetUrl) tabManager.createTab(card.targetUrl, card.title, true);
      break;
    case 'drawer_matrix':
      openDrawer(matrixDrawer, btnToggleMatrix);
      break;
    case 'drawer_ledger':
      openDrawer(ledgerDrawer, btnToggleLedger);
      break;
    case 'drawer_wasm':
      openDrawer(wasmDrawer, btnToggleWasm);
      break;
  }
}

function openCardStudio(editingCard?: PortalCard) {
  closeAllDrawers();
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserHide();
  }
  cardStudioDrawer.classList.add('open');

  cardStudioHeaderTitle.textContent = editingCard ? `Edit: ${editingCard.title}` : 'Portal Card Studio & Configurator';

  const EMOJI_OPTIONS = ['⚡', '⚙️', '💬', '🧩', '📜', '🛡️', '🍿', '📺', '📡', '🌐', '🤖', '🏠', '🔒', '📦', '💻', '🎮'];
  let selectedEmoji = editingCard ? editingCard.icon : '🌐';

  const cards = cardManager.getCards();

  cardStudioBody.innerHTML = `
    <!-- Card Form -->
    <div class="studio-section">
      <div class="studio-section-title">
        <span>${editingCard ? 'Reconfigure Card' : 'Create New Card'}</span>
        ${editingCard ? `<button type="button" class="primary-btn" id="btnStudioNewMode" style="padding: 2px 8px; font-size: 0.72rem;">+ New</button>` : ''}
      </div>

      <form id="cardStudioForm" style="display: flex; flex-direction: column; gap: 10px;">
        <input type="hidden" id="studioCardId" value="${editingCard ? editingCard.id : ''}" />

        <div class="studio-form-group">
          <label class="studio-label" for="studioTitle">Card Title</label>
          <input type="text" class="studio-input" id="studioTitle" required placeholder="e.g. Jellyfin VOD, Home Assistant" value="${editingCard ? editingCard.title : ''}" />
        </div>

        <div class="studio-form-group">
          <label class="studio-label" for="studioTargetUrl">Target URL / Route</label>
          <input type="text" class="studio-input" id="studioTargetUrl" placeholder="https://... or http://localhost:8096 or mesh://..." value="${editingCard?.targetUrl || ''}" />
        </div>

        <div class="studio-form-group">
          <label class="studio-label">Icon / Emoji</label>
          <div style="display: flex; gap: 8px; align-items: center;">
            <input type="text" class="studio-input" id="studioIconInput" style="width: 50px; text-align: center; font-size: 1.1rem;" maxlength="4" value="${selectedEmoji}" />
            <div class="emoji-palette" id="studioEmojiPalette">
              ${EMOJI_OPTIONS.map((e) => `<button type="button" class="emoji-btn ${e === selectedEmoji ? 'active' : ''}">${e}</button>`).join('')}
            </div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div class="studio-form-group">
            <label class="studio-label" for="studioBadgeText">Badge Label</label>
            <input type="text" class="studio-input" id="studioBadgeText" placeholder="e.g. HOMELAB LAN" value="${editingCard ? editingCard.badgeText : 'CUSTOM'}" />
          </div>

          <div class="studio-form-group">
            <label class="studio-label" for="studioBadgeType">Badge Color</label>
            <select class="studio-select" id="studioBadgeType">
              <option value="local" ${editingCard?.badgeType === 'local' ? 'selected' : ''}>Local (Blue)</option>
              <option value="internal" ${editingCard?.badgeType === 'internal' ? 'selected' : ''}>Internal (Purple)</option>
              <option value="secure" ${editingCard?.badgeType === 'secure' ? 'selected' : ''}>Secure (Green)</option>
              <option value="enterprise" ${editingCard?.badgeType === 'enterprise' ? 'selected' : ''}>Enterprise (Cyan)</option>
            </select>
          </div>
        </div>

        <div class="studio-form-group">
          <label class="studio-label" for="studioActionType">Click Action</label>
          <select class="studio-select" id="studioActionType">
            <option value="navigate" ${editingCard?.actionType === 'navigate' ? 'selected' : ''}>Open in Current Tab</option>
            <option value="new_tab" ${editingCard?.actionType === 'new_tab' ? 'selected' : ''}>Open in New Tab</option>
            <option value="drawer_matrix" ${editingCard?.actionType === 'drawer_matrix' ? 'selected' : ''}>Open Matrix Chat Drawer</option>
            <option value="drawer_ledger" ${editingCard?.actionType === 'drawer_ledger' ? 'selected' : ''}>Open Provenance Ledger Drawer</option>
            <option value="drawer_wasm" ${editingCard?.actionType === 'drawer_wasm' ? 'selected' : ''}>Open WASM Shelf Drawer</option>
          </select>
        </div>

        <div class="studio-form-group">
          <label class="studio-label" for="studioDesc">Description</label>
          <textarea class="studio-textarea" id="studioDesc" placeholder="Brief summary of the endpoint or service...">${editingCard ? editingCard.description : ''}</textarea>
        </div>

        <div style="display: flex; gap: 8px; margin-top: 6px;">
          <button type="submit" class="primary-btn" style="flex: 1;">${editingCard ? 'Save Changes' : '+ Add Card to Portal'}</button>
          ${editingCard ? `<button type="button" class="icon-btn" id="btnCancelEdit" style="border-radius: var(--radius-sm); padding: 0 12px; font-size: 0.8rem; width: auto; height: 34px;">Cancel</button>` : ''}
        </div>
      </form>
    </div>

    <!-- Reorder & Manage Cards List -->
    <div class="studio-section" style="border-bottom: none; margin-bottom: 0;">
      <div class="studio-section-title">
        <span>Configured Cards (${cards.length})</span>
        <button type="button" class="icon-btn" id="btnResetCards" style="font-size: 0.72rem; padding: 2px 8px; width: auto; height: auto;" title="Restore default homelab cards">↺ Reset Defaults</button>
      </div>

      <div style="display: flex; flex-direction: column; gap: 8px;" id="studioCardList">
        ${cards.map((c, idx) => `
          <div class="studio-card-row">
            <div class="studio-card-info">
              <span class="studio-card-icon">${c.icon}</span>
              <div class="studio-card-text">
                <span class="studio-card-name">${c.title}</span>
                <span class="studio-card-url">${c.actionType === 'navigate' || c.actionType === 'new_tab' ? (c.targetUrl || 'about:blank') : `[Action: ${c.actionType}]`}</span>
              </div>
            </div>
            <div class="studio-card-actions">
              <button type="button" class="studio-action-btn" data-move-up="${c.id}" ${idx === 0 ? 'disabled style="opacity:0.2;"' : ''} title="Move Up">▲</button>
              <button type="button" class="studio-action-btn" data-move-down="${c.id}" ${idx === cards.length - 1 ? 'disabled style="opacity:0.2;"' : ''} title="Move Down">▼</button>
              <button type="button" class="studio-action-btn" data-edit-card="${c.id}" title="Edit Card">✏️</button>
              <button type="button" class="studio-action-btn delete" data-delete-card="${c.id}" title="Delete Card">🗑️</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  // Emoji picker click
  const iconInput = cardStudioBody.querySelector('#studioIconInput') as HTMLInputElement;
  cardStudioBody.querySelectorAll('.emoji-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      cardStudioBody.querySelectorAll('.emoji-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      iconInput.value = btn.textContent || '🌐';
    });
  });

  // Switch to new card mode button
  cardStudioBody.querySelector('#btnStudioNewMode')?.addEventListener('click', () => {
    openCardStudio();
  });

  cardStudioBody.querySelector('#btnCancelEdit')?.addEventListener('click', () => {
    openCardStudio();
  });

  // Form submit
  const form = cardStudioBody.querySelector('#cardStudioForm') as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = (cardStudioBody.querySelector('#studioCardId') as HTMLInputElement).value || undefined;
    const title = (cardStudioBody.querySelector('#studioTitle') as HTMLInputElement).value.trim();
    const targetUrl = (cardStudioBody.querySelector('#studioTargetUrl') as HTMLInputElement).value.trim();
    const icon = iconInput.value.trim() || '🌐';
    const badgeText = (cardStudioBody.querySelector('#studioBadgeText') as HTMLInputElement).value.trim() || 'LOCAL';
    const badgeType = (cardStudioBody.querySelector('#studioBadgeType') as HTMLSelectElement).value as CardBadgeType;
    const actionType = (cardStudioBody.querySelector('#studioActionType') as HTMLSelectElement).value as CardActionType;
    const description = (cardStudioBody.querySelector('#studioDesc') as HTMLTextAreaElement).value.trim();

    cardManager.saveCard({
      id,
      title,
      targetUrl,
      icon,
      badgeText,
      badgeType,
      actionType,
      description,
    });

    openCardStudio(); // re-render studio
    const active = tabManager.getActiveTab();
    if (active && active.url === 'mesh://home') {
      renderActiveTab(active);
    }
  });

  // Reorder and delete actions
  cardStudioBody.querySelectorAll('[data-move-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-move-up')!;
      cardManager.moveCard(id, 'up');
      openCardStudio(editingCard);
      const active = tabManager.getActiveTab();
      if (active && active.url === 'mesh://home') renderActiveTab(active);
    });
  });

  cardStudioBody.querySelectorAll('[data-move-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-move-down')!;
      cardManager.moveCard(id, 'down');
      openCardStudio(editingCard);
      const active = tabManager.getActiveTab();
      if (active && active.url === 'mesh://home') renderActiveTab(active);
    });
  });

  cardStudioBody.querySelectorAll('[data-edit-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-edit-card')!;
      const card = cardManager.getCard(id);
      if (card) openCardStudio(card);
    });
  });

  cardStudioBody.querySelectorAll('[data-delete-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-card')!;
      const card = cardManager.getCard(id);
      if (card && confirm(`Are you sure you want to delete "${card.title}"?`)) {
        cardManager.deleteCard(id);
        openCardStudio();
        const active = tabManager.getActiveTab();
        if (active && active.url === 'mesh://home') renderActiveTab(active);
      }
    });
  });

  cardStudioBody.querySelector('#btnResetCards')?.addEventListener('click', () => {
    if (confirm('Reset all portal cards back to sovereign homelab factory defaults?')) {
      cardManager.resetToDefaults();
      openCardStudio();
      const active = tabManager.getActiveTab();
      if (active && active.url === 'mesh://home') renderActiveTab(active);
    }
  });
}

function renderPlaygroundView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'playground-view';

  let currentLanguage: SupportedLanguage = 'python';
  let currentLanguageTemplates = PLAYGROUND_TEMPLATES.filter((t) => t.language === currentLanguage);
  let currentTemplate = currentLanguageTemplates[0] || PLAYGROUND_TEMPLATES[0];

  container.innerHTML = `
    <div class="playground-header">
      <div class="playground-title-group">
        <span class="security-badge internal" id="pgLanguageBadge">PYTHON</span>
        <h2 class="playground-title">Interactive Runtime & REPL</h2>

        <div class="language-dropdown-wrapper">
          <label for="pgLanguageSelect" class="lang-label">Runtime:</label>
          <select id="pgLanguageSelect" class="language-select">
            ${SUPPORTED_LANGUAGES.map((lang) => `
              <option value="${lang.id}" ${lang.id === currentLanguage ? 'selected' : ''}>
                ${lang.icon} ${lang.name}
              </option>
            `).join('')}
          </select>
        </div>
      </div>
      <div class="template-selector" id="pgTemplateSelector"></div>
    </div>

    <div class="playground-split">
      <div class="editor-panel">
        <div class="panel-toolbar">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span id="pgTemplateName">Snippet: ${currentTemplate.name}</span>
            <span class="security-badge local" id="pgLangPill" style="font-size:0.68rem; padding: 2px 6px;">${currentTemplate.category}</span>
          </div>
          <button class="primary-btn" id="btnRunPlayground" style="padding: 4px 14px; font-size: 0.82rem;">▶ Run Code</button>
        </div>
        <textarea class="code-textarea" id="pgCodeInput" spellcheck="false">${currentTemplate.code}</textarea>
      </div>

      <div class="terminal-panel">
        <div class="panel-toolbar">
          <span>Virtual WASM Terminal (Stdout / Stderr)</span>
          <button class="icon-btn" id="btnClearTerminal" style="width: 24px; height: 24px; font-size: 0.75rem;" title="Clear Output">✕</button>
        </div>
        <div class="terminal-body" id="pgTerminalBody">
          <div class="terminal-log-line">// Ready. Selected runtime: Python 3 (Interactive Substrate).</div>
          <div class="terminal-log-line">// Click "▶ Run Code" or switch runtime to Mojo 🔥, JavaScript, or WAT.</div>
        </div>
      </div>
    </div>
  `;

  const langSelect = container.querySelector('#pgLanguageSelect') as HTMLSelectElement;
  const langBadge = container.querySelector('#pgLanguageBadge') as HTMLElement;
  const langPill = container.querySelector('#pgLangPill') as HTMLElement;
  const selector = container.querySelector('#pgTemplateSelector') as HTMLElement;
  const nameEl = container.querySelector('#pgTemplateName') as HTMLElement;
  const codeArea = container.querySelector('#pgCodeInput') as HTMLTextAreaElement;
  const termBody = container.querySelector('#pgTerminalBody') as HTMLElement;
  const btnRun = container.querySelector('#btnRunPlayground') as HTMLButtonElement;
  const btnClear = container.querySelector('#btnClearTerminal') as HTMLButtonElement;

  function refreshTemplates() {
    selector.innerHTML = '';
    currentLanguageTemplates = PLAYGROUND_TEMPLATES.filter((t) => t.language === currentLanguage);
    currentTemplate = currentLanguageTemplates[0] || PLAYGROUND_TEMPLATES[0];

    const currentLangObj = SUPPORTED_LANGUAGES.find((l) => l.id === currentLanguage);
    if (currentLangObj) {
      langBadge.textContent = currentLangObj.badge;
    }

    nameEl.textContent = `Snippet: ${currentTemplate.name}`;
    langPill.textContent = currentTemplate.category;
    codeArea.value = currentTemplate.code;

    currentLanguageTemplates.forEach((tpl) => {
      const btn = document.createElement('button');
      btn.className = `template-btn ${tpl.id === currentTemplate.id ? 'active' : ''}`;
      btn.textContent = tpl.name;
      btn.addEventListener('click', () => {
        currentTemplate = tpl;
        nameEl.textContent = `Snippet: ${tpl.name}`;
        langPill.textContent = tpl.category;
        codeArea.value = tpl.code;
        selector.querySelectorAll('.template-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
      selector.appendChild(btn);
    });
  }

  langSelect.addEventListener('change', () => {
    currentLanguage = langSelect.value as SupportedLanguage;
    refreshTemplates();
    termBody.innerHTML = `
      <div class="terminal-log-line">// Switched runtime to: ${langSelect.options[langSelect.selectedIndex].text}</div>
      <div class="terminal-log-line">// Template loaded. Click "▶ Run Code" to execute.</div>
    `;
  });

  refreshTemplates();

  btnClear.addEventListener('click', () => {
    termBody.innerHTML = '<div class="terminal-log-line">// Terminal output cleared.</div>';
  });

  btnRun.addEventListener('click', async () => {
    btnRun.disabled = true;
    btnRun.textContent = 'Executing...';
    const code = codeArea.value;

    const res = await runPlaygroundCode(code, currentLanguage);
    termBody.innerHTML = '';

    res.logs.forEach((log) => {
      const line = document.createElement('div');
      line.className = `terminal-log-line ${log.includes('[ERROR]') || log.includes('[RUNTIME ERROR]') ? 'error' : ''}`;
      line.textContent = log;
      termBody.appendChild(line);
    });

    if (res.output !== undefined) {
      const outLine = document.createElement('div');
      outLine.className = 'terminal-log-line';
      outLine.style.color = 'var(--accent-cyan)';
      outLine.textContent = `↳ Return Value: ${JSON.stringify(res.output, null, 2)}`;
      termBody.appendChild(outLine);
    }

    const meta = document.createElement('div');
    meta.className = 'terminal-meta-line';
    meta.textContent = `[COMPLETED in ${res.durationMs}ms] Language: ${res.language.toUpperCase()} | Telemetry recorded to HAL-fm Provenance Ledger.`;
    termBody.appendChild(meta);

    termBody.scrollTop = termBody.scrollHeight;
    btnRun.disabled = false;
    btnRun.textContent = '▶ Run Code';
  });

  return container;
}

// ==============================================================================
// Sovereign Host Filesystem Workspace View (FS-Tree & Editor)
// ==============================================================================

function renderHostFsWorkspaceView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'studio-container';

  function updateView() {
    const listing = hostFS.getCurrentListing();
    const currentPath = hostFS.getCurrentPath();
    const selectedPath = hostFS.getSelectedFilePath();
    const selectedContent = hostFS.getSelectedFileContent();
    const isModified = hostFS.getIsModified();

    const cleanPath = currentPath === '.' ? '' : currentPath;
    const segments = cleanPath.split('/').filter(Boolean);

    container.innerHTML = `
      <div class="studio-topbar">
        <div class="studio-topbar-left">
          <span style="font-weight: 700; font-size: 0.88rem; color: var(--fg-strong); display: flex; align-items: center; gap: 6px;">
            <span style="color: var(--accent-cyan);">📂</span> Host Filesystem Workspace
          </span>
          <div class="domfs-breadcrumb-bar" style="margin: 0; padding: 2px 8px; background: transparent; border: none;">
            <span class="domfs-crumb" data-host-ws-crumb=".">workspace:/</span>
            ${segments
              .map((seg, idx) => {
                const sub = segments.slice(0, idx + 1).join('/');
                return `<span>/</span><span class="domfs-crumb ${idx === segments.length - 1 ? 'active' : ''}" data-host-ws-crumb="${sub}">${seg}</span>`;
              })
              .join('')}
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          ${currentPath !== '.' ? `<button type="button" class="studio-action-btn" id="btnHostWsUp" style="padding: 3px 8px; width: auto; font-size: 0.74rem;">↑ Up Folder</button>` : ''}
          <button type="button" class="studio-action-btn" id="btnHostWsOpenInNeovim" style="padding: 3px 8px; width: auto; font-size: 0.74rem; border-color: var(--accent-blue); color: var(--accent-blue);" ${!selectedPath ? 'disabled' : ''}>⌨️ Open in Neovim</button>
          <button type="button" class="primary-btn" id="btnHostWsSave" style="padding: 4px 12px; font-size: 0.78rem;" ${!selectedPath ? 'disabled' : ''}>💾 Save to Disk</button>
        </div>
      </div>

      <div class="studio-split-layout">
        <!-- Folders and Files Tree Pane -->
        <div class="studio-files-pane" style="width: 280px; min-width: 220px;">
          <div class="studio-pane-header">
            <span>Workstation Folders (${listing.directories.length}) & Files (${listing.files.length})</span>
          </div>
          <div class="domfs-tree-list" style="padding: 8px;">
            ${listing.directories.map((d) => `
              <div class="domfs-tree-item" data-host-ws-dir="${d.path}">
                <span class="domfs-dir-icon">📁</span>
                <span class="domfs-dir-name">${d.name}</span>
                <span class="domfs-tag-badge">dir</span>
              </div>
            `).join('')}

            ${listing.files.map((f) => `
              <div class="domfs-tree-item ${f.path === selectedPath ? 'selected' : ''}" data-host-ws-file="${f.path}">
                <span class="domfs-dir-icon">📄</span>
                <span class="domfs-dir-name">${f.name}</span>
                <span class="domfs-tag-badge">${f.extension || 'file'}</span>
                <span class="domfs-child-pill">${f.size > 1024 ? Math.round(f.size / 1024) + ' KB' : f.size + ' B'}</span>
              </div>
            `).join('')}

            ${listing.directories.length === 0 && listing.files.length === 0 ? `
              <div style="font-size:0.76rem; color:var(--fg-dim); font-style:italic; padding:6px 8px;">(Folder empty)</div>
            ` : ''}
          </div>
        </div>

        <!-- File Inspection & Editing Area -->
        <div class="neovim-panel" style="flex: 1;">
          <div style="background: var(--bg-surface); padding: 6px 12px; border-bottom: 1px solid var(--line-subtle); display: flex; align-items: center; justify-content: space-between;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 0.78rem; font-weight: 600; color: var(--fg-strong);">${selectedPath || 'No file selected'}</span>
              ${isModified ? '<span style="color: var(--accent-amber); font-size: 0.7rem; font-weight: 700;">● MODIFIED</span>' : ''}
            </div>
            <span style="font-size: 0.7rem; color: var(--fg-dim);">Native Rust Host-FS Substrate</span>
          </div>

          ${selectedPath ? `
            <div class="neovim-editor-body">
              <textarea class="neovim-textarea" id="hostWsEditor" spellcheck="false">${selectedContent}</textarea>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--fg-dim); gap: 10px;">
              <span style="font-size: 2rem;">📂</span>
              <span style="font-size: 0.9rem; font-weight: 600; color: var(--fg-strong);">Workstation Host Filesystem</span>
              <span style="font-size: 0.8rem; color: var(--fg-muted);">Select any folder or file to inspect, live edit, or open in Neovim.</span>
            </div>
          `}
        </div>
      </div>
    `;

    // Attach events
    container.querySelectorAll('[data-host-ws-crumb]').forEach((el) => {
      el.addEventListener('click', async () => {
        const p = el.getAttribute('data-host-ws-crumb')!;
        await hostFS.loadDirectory(p);
        updateView();
      });
    });

    container.querySelectorAll('[data-host-ws-dir]').forEach((el) => {
      el.addEventListener('click', async () => {
        const p = el.getAttribute('data-host-ws-dir')!;
        await hostFS.loadDirectory(p);
        updateView();
      });
    });

    container.querySelector('#btnHostWsUp')?.addEventListener('click', async () => {
      const cur = hostFS.getCurrentPath();
      const parent = cur.includes('/') ? cur.substring(0, cur.lastIndexOf('/')) || '.' : '.';
      await hostFS.loadDirectory(parent);
      updateView();
    });

    container.querySelectorAll('[data-host-ws-file]').forEach((el) => {
      el.addEventListener('click', async () => {
        const p = el.getAttribute('data-host-ws-file')!;
        await hostFS.openFile(p);
        updateView();
      });
    });

    const wsEditor = container.querySelector('#hostWsEditor') as HTMLTextAreaElement;
    if (wsEditor) {
      wsEditor.addEventListener('input', () => {
        hostFS.setSelectedFileContent(wsEditor.value);
      });
    }

    container.querySelector('#btnHostWsSave')?.addEventListener('click', async () => {
      const ok = await hostFS.saveSelectedFile();
      if (ok) {
        alert('✓ Saved file to host disk!');
        updateView();
      } else {
        alert('Could not save file to disk.');
      }
    });

    container.querySelector('#btnHostWsOpenInNeovim')?.addEventListener('click', () => {
      const filePath = hostFS.getSelectedFilePath();
      const content = hostFS.getSelectedFileContent();
      if (filePath) {
        codeStudio.createNewFile(filePath, content);
        tabManager.createTab('mesh://studio', 'Sovereign Code Studio (Neovim & Git)', true);
      }
    });
  }

  updateView();
  return container;
}

// ==============================================================================
// Sovereign Code Studio View (Neovim & Git)
// ==============================================================================

function renderStudioView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'studio-container';

  let studioTab: 'editor' | 'config' = codeStudio.getWorkspaceConfig().isConfigured ? 'editor' : 'config';

  function updateView() {
    const files = codeStudio.getFiles();
    const activeFile = codeStudio.getActiveFile() || files[0];
    const gitState = codeStudio.getGitState();
    const wsCfg = codeStudio.getWorkspaceConfig();
    const keys = trustManager.getKeys();
    const vimMode = codeStudio.getVimMode();
    const statusMsg = codeStudio.getStatusMessage();

    const lines = (activeFile ? activeFile.content : '').split('\n');
    const lineCount = Math.max(lines.length, 1);
    const lineNumbersHtml = Array.from({ length: lineCount }, (_, i) => `<div>${i + 1}</div>`).join('');

    container.innerHTML = `
      <div class="studio-topbar">
        <div class="studio-topbar-left">
          <span style="font-weight: 700; font-size: 0.88rem; color: var(--fg-strong); display: flex; align-items: center; gap: 6px;">
            <span style="color: var(--accent-blue);">⌨️</span> Neovim & Git Studio
          </span>
          <div class="trust-tabs" style="border-bottom:none; margin:0; padding:0; display:flex; gap:4px;">
            <button type="button" class="trust-tab-btn ${studioTab === 'config' ? 'active' : ''}" data-studio-tab="config" style="padding: 3px 10px; font-size: 0.74rem;">
              ⚙️ Workspace & Git Config
            </button>
            <button type="button" class="trust-tab-btn ${studioTab === 'editor' ? 'active' : ''}" data-studio-tab="editor" style="padding: 3px 10px; font-size: 0.74rem;">
              ⌨️ Modal Editor (${files.length})
            </button>
          </div>
          ${studioTab === 'editor' ? `
            <div class="buffer-strip" id="studioBufferStrip" style="margin-left: 8px;">
              ${files.map((f) => `
                <div class="buffer-tab ${f.path === activeFile?.path ? 'active' : ''}" data-file-path="${f.path}">
                  <span>${f.filename}</span>
                  ${f.isModified ? '<span style="color: var(--accent-amber); font-size: 0.65rem;">●</span>' : ''}
                  <button type="button" class="buffer-close-btn" data-close-file="${f.path}" style="background:none; border:none; color:var(--fg-dim); cursor:pointer; font-size:0.7rem; margin-left:4px;" title="Close buffer">×</button>
                </div>
              `).join('')}
              <button type="button" class="buffer-tab" id="btnNewBuffer" style="border-style: dashed; padding: 3px 8px; font-size:0.74rem;" title="Create new buffer">+ New</button>
            </div>
          ` : ''}
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="security-badge ${gitState.remoteUrl ? 'secure' : 'local'}" style="font-size: 0.7rem;">
            BRANCH: ${gitState.currentBranch}
          </span>
          ${studioTab === 'editor' && activeFile ? `
            <button type="button" class="primary-btn" id="btnStudioSave" style="padding: 4px 12px; font-size: 0.78rem;">:w Save</button>
          ` : ''}
        </div>
      </div>

      ${studioTab === 'config' ? renderStudioConfig(wsCfg, keys) : renderStudioEditor(files, activeFile, gitState, vimMode, statusMsg, lineNumbersHtml)}
    `;

    attachStudioEvents();
  }

  function renderStudioConfig(wsCfg: WorkspaceConfig, keys: CryptographicKey[]): string {
    const profiles = gitProfileManager.getProfiles();
    const activeProfile = gitProfileManager.getActiveProfile();
    const repos = gitProfileManager.getRepositoriesForWorkspace();
    const activeRepo = gitProfileManager.getActiveRepository();

    return `
      <div style="max-width: 900px; margin: 20px auto; padding: 0 16px; width: 100%; display: flex; flex-direction: column; gap: 20px;">
        <!-- Header Banner -->
        <div class="trust-card" style="padding: 16px 20px; border-left: 4px solid var(--accent-blue);">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
            <div>
              <div style="font-weight: 700; font-size: 1.05rem; color: var(--fg-strong);">Sovereign Git Profiles & Multi-Host Engine</div>
              <div style="color: var(--fg-muted); font-size: 0.82rem; margin-top: 2px;">
                Seamlessly load local self-hosted Forgejo instances alongside GitHub accounts. Execute first-class native Git operations and bind repositories to your workspace.
              </div>
            </div>
            <div style="display: flex; gap: 8px; align-items: center;">
              <span class="security-badge secure" style="font-size: 0.72rem; background: var(--accent-cyan); color: #000; font-weight: 700;">BAKED LIBGIT2 (IN-PROCESS)</span>
              <span class="security-badge ${wsCfg.isConfigured ? 'secure' : 'internal'}" style="font-size: 0.72rem;">
                ${wsCfg.isConfigured ? 'CONFIGURED' : 'INITIAL STATE'}
              </span>
            </div>
          </div>
        </div>

        <!-- 1. Git Profiles Panel -->
        <div class="trust-card" style="padding: 18px 20px;">
          <div class="trust-card-header" style="margin-bottom: 14px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.2rem;">🦊</span>
              <div>
                <span class="trust-card-title">Git Profiles (Forgejo & GitHub Multi-Account)</span>
                <div style="font-size: 0.76rem; color: var(--fg-muted);">Each profile isolates credentials, commit author identity, and SSH/PAT tokens.</div>
              </div>
            </div>
            <button type="button" class="studio-action-btn" id="btnToggleAddProfileForm" style="width: auto; padding: 4px 12px; font-size: 0.78rem;">+ Add Profile</button>
          </div>

          <!-- Add Profile Form (Collapsible) -->
          <div id="addProfileFormContainer" style="display: none; background: #161b22; border: 1px solid var(--line-subtle); border-radius: var(--radius-sm); padding: 14px; margin-bottom: 16px;">
            <div style="font-weight: 600; font-size: 0.85rem; color: var(--fg-strong); margin-bottom: 10px;">Register New Git Profile</div>
            <form id="formAddGitProfile" style="display: flex; flex-direction: column; gap: 10px;">
              <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px;">
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfId">Profile ID</label>
                  <input type="text" class="studio-input" id="newProfId" placeholder="e.g. forgejo-work" required />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfName">Display Label</label>
                  <input type="text" class="studio-input" id="newProfName" placeholder="e.g. Work Forgejo" required />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfProvider">Provider Type</label>
                  <select class="studio-select" id="newProfProvider">
                    <option value="forgejo">Forgejo (Self-Hosted)</option>
                    <option value="github">GitHub</option>
                    <option value="gitea">Gitea</option>
                    <option value="gitlab">GitLab</option>
                    <option value="custom">Custom Remote</option>
                  </select>
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 10px;">
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfServerUrl">Server Host URL</label>
                  <input type="text" class="studio-input" id="newProfServerUrl" placeholder="https://forgejo.mesh.internal or https://github.com" required />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfUsername">Account Username</label>
                  <input type="text" class="studio-input" id="newProfUsername" placeholder="e.g. operator" required />
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfAuthorName">Commit Author Name</label>
                  <input type="text" class="studio-input" id="newProfAuthorName" placeholder="e.g. Operator" required />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfAuthorEmail">Commit Author Email</label>
                  <input type="email" class="studio-input" id="newProfAuthorEmail" placeholder="e.g. user@homelab.internal" required />
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfToken">Personal Access Token (PAT) / API Secret</label>
                  <input type="password" class="studio-input" id="newProfToken" placeholder="ghp_... or Forgejo token (optional)" />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="newProfSshKey">Custom SSH Key Path (Optional)</label>
                  <input type="text" class="studio-input" id="newProfSshKey" placeholder="~/.ssh/id_ed25519" />
                </div>
              </div>
              <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px;">
                <button type="button" class="studio-action-btn" id="btnCancelAddProfile" style="width: auto;">Cancel</button>
                <button type="submit" class="primary-btn" style="height: 34px; padding: 0 16px;">Save Git Profile</button>
              </div>
            </form>
          </div>

          <!-- Profiles Cards Grid -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 12px;">
            ${profiles.map((p) => {
              const isActive = p.id === activeProfile.id;
              const icon = p.provider === 'forgejo' ? '🦊' : p.provider === 'github' ? '🐙' : '📁';
              return `
                <div style="border: 1px solid ${isActive ? 'var(--accent-blue)' : 'var(--line-subtle)'}; background: ${isActive ? 'rgba(56, 189, 248, 0.05)' : '#0d1117'}; border-radius: var(--radius-sm); padding: 14px; display: flex; flex-direction: column; gap: 8px;">
                  <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <span style="font-size: 1.3rem;">${icon}</span>
                      <div>
                        <div style="font-weight: 700; font-size: 0.9rem; color: var(--fg-strong);">${escapeHtml(p.name)}</div>
                        <div style="font-size: 0.72rem; color: var(--fg-dim); font-family: var(--font-mono);">${escapeHtml(p.id)}</div>
                      </div>
                    </div>
                    <span class="security-badge ${isActive ? 'secure' : 'internal'}" style="font-size: 0.65rem;">
                      ${isActive ? '⭐ ACTIVE PROFILE' : 'STANDBY'}
                    </span>
                  </div>

                  <div style="display: flex; flex-direction: column; gap: 4px; font-size: 0.76rem; color: var(--fg-muted); margin-top: 4px;">
                    <div><strong>Host:</strong> <span style="font-family: var(--font-mono); color: var(--accent-cyan);">${escapeHtml(p.serverUrl)}</span></div>
                    <div><strong>User:</strong> <span style="font-family: var(--font-mono);">@${escapeHtml(p.username)}</span></div>
                    <div><strong>Author:</strong> ${escapeHtml(p.authorName)} &lt;${escapeHtml(p.authorEmail)}&gt;</div>
                    <div><strong>Auth:</strong> ${p.token ? '<span style="color: var(--accent-green);">✓ PAT Token Configured</span>' : '<span style="color: var(--fg-dim);">No token stored</span>'} ${p.sshKeyPath ? ` | SSH: ${escapeHtml(p.sshKeyPath)}` : ''}</div>
                  </div>

                  <div style="display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap;">
                    ${!isActive ? `<button type="button" class="primary-btn" data-activate-profile="${p.id}" style="padding: 4px 10px; font-size: 0.72rem; height: 28px;">Use Profile</button>` : ''}
                    <button type="button" class="studio-action-btn" data-test-profile="${p.id}" style="width: auto; padding: 4px 10px; font-size: 0.72rem; height: 28px;">🔌 Test Remote</button>
                    ${profiles.length > 1 ? `<button type="button" class="studio-action-btn delete" data-delete-profile="${p.id}" style="width: auto; padding: 4px 10px; font-size: 0.72rem; height: 28px;">Delete</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- 2. Workspace Repositories Panel -->
        <div class="trust-card" style="padding: 18px 20px;">
          <div class="trust-card-header" style="margin-bottom: 14px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.2rem;">📦</span>
              <div>
                <span class="trust-card-title">Workspace Repositories</span>
                <div style="font-size: 0.76rem; color: var(--fg-muted);">Repositories bound to this workspace. Clone from Forgejo / GitHub or attach an existing host folder.</div>
              </div>
            </div>
            <div style="display: flex; gap: 6px;">
              <button type="button" class="primary-btn" id="btnOpenCloneModal" style="padding: 4px 12px; font-size: 0.78rem; height: 28px;">📥 Clone Repo</button>
              <button type="button" class="studio-action-btn" id="btnOpenAddLocalRepo" style="width: auto; padding: 4px 12px; font-size: 0.78rem; height: 28px;">📂 Add Local Repo</button>
            </div>
          </div>

          <!-- Clone / Attach Repository Form (Collapsible) -->
          <div id="cloneRepoFormContainer" style="display: none; background: #161b22; border: 1px solid var(--line-subtle); border-radius: var(--radius-sm); padding: 14px; margin-bottom: 16px;">
            <div style="font-weight: 600; font-size: 0.85rem; color: var(--fg-strong); margin-bottom: 10px;">Clone Remote Repository with First-Class Host Git</div>
            <form id="formCloneRepo" style="display: flex; flex-direction: column; gap: 10px;">
              <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 10px;">
                <div class="studio-form-group">
                  <label class="studio-label" for="cloneUrlInput">Git Remote Repository URL</label>
                  <input type="text" class="studio-input" id="cloneUrlInput" placeholder="https://forgejo.mesh.internal/user/repo.git or https://github.com/user/repo.git" required />
                </div>
                <div class="studio-form-group">
                  <label class="studio-label" for="cloneProfileSelect">Authentication Profile</label>
                  <select class="studio-select" id="cloneProfileSelect">
                    ${profiles.map((p) => `<option value="${p.id}" ${p.id === activeProfile.id ? 'selected' : ''}>${escapeHtml(p.name)} (${p.provider})</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="studio-form-group">
                <label class="studio-label" for="cloneDestDir">Destination Directory (Optional / Relative)</label>
                <input type="text" class="studio-input" id="cloneDestDir" placeholder="Leave empty for default folder name" />
              </div>
              <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px;">
                <button type="button" class="studio-action-btn" id="btnCancelClone" style="width: auto;">Cancel</button>
                <button type="submit" class="primary-btn" id="btnSubmitClone" style="height: 34px; padding: 0 16px;">⚡ Clone & Add to Workspace</button>
              </div>
            </form>
          </div>

          <!-- Repositories List -->
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${repos.map((r) => {
              const isRepoActive = activeRepo && activeRepo.id === r.id;
              const repoProf = gitProfileManager.getProfile(r.profileId);
              const profIcon = repoProf?.provider === 'forgejo' ? '🦊' : repoProf?.provider === 'github' ? '🐙' : '📁';
              return `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; background: ${isRepoActive ? 'rgba(56, 189, 248, 0.05)' : '#161b22'}; border: 1px solid ${isRepoActive ? 'var(--accent-cyan)' : 'var(--line-subtle)'}; border-radius: var(--radius-xs); flex-wrap: wrap; gap: 10px;">
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-size: 1.1rem;">📦</span>
                    <div>
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <span style="font-weight: 700; font-size: 0.88rem; color: var(--fg-strong);">${escapeHtml(r.name)}</span>
                        <span class="security-badge secure" style="font-size: 0.62rem; padding: 1px 6px;">branch: ${escapeHtml(r.currentBranch)}</span>
                        ${isRepoActive ? '<span class="security-badge secure" style="font-size: 0.62rem; background: var(--accent-cyan); color: #000;">ACTIVE REPO</span>' : ''}
                      </div>
                      <div style="font-size: 0.74rem; color: var(--fg-dim); font-family: var(--font-mono); margin-top: 2px;">
                        Path: ${escapeHtml(r.localPath)}
                        ${r.remoteUrl ? ` | Remote: <span style="color: var(--accent-cyan);">${escapeHtml(r.remoteUrl)}</span>` : ''}
                      </div>
                    </div>
                  </div>

                  <div style="display: flex; align-items: center; gap: 8px;">
                    <span class="security-badge internal" style="font-size: 0.68rem;">
                      ${profIcon} ${repoProf ? escapeHtml(repoProf.name) : r.profileId}
                    </span>
                    ${!isRepoActive ? `<button type="button" class="primary-btn" data-switch-repo="${r.id}" style="padding: 2px 8px; font-size: 0.72rem; height: 26px;">Activate</button>` : ''}
                    <button type="button" class="studio-action-btn" data-sync-repo="${r.id}" style="width: auto; padding: 2px 8px; font-size: 0.72rem; height: 26px;">🔄 git pull</button>
                    <button type="button" class="studio-action-btn delete" data-remove-repo="${r.id}" style="width: auto; padding: 2px 8px; font-size: 0.72rem; height: 26px;">Remove</button>
                  </div>
                </div>
              `;
            }).join('')}

            ${repos.length === 0 ? `
              <div style="font-size: 0.78rem; color: var(--fg-dim); font-style: italic; padding: 16px; text-align: center; border: 1px dashed var(--line-subtle); border-radius: var(--radius-xs);">
                No repositories bound to this workspace. Click "📥 Clone Repo" or "📂 Add Local Repo" above to track repositories here.
              </div>
            ` : ''}
          </div>
        </div>

        <!-- 3. Workspace & Signing Parameters -->
        <div class="trust-card" style="padding: 18px 20px;">
          <div class="trust-card-header">
            <span class="trust-card-title">⚙️ Workspace & Cryptographic Attestation</span>
            <span class="security-badge secure">HOST INTEGRATION</span>
          </div>

          <form id="studioConfigForm" style="display: flex; flex-direction: column; gap: 14px; margin-top: 12px;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="studio-form-group">
                <label class="studio-label" for="wsRoot">Workspace Root Directory</label>
                <input type="text" class="studio-input" id="wsRoot" value="${wsCfg.workspaceRoot}" placeholder="e.g. . or /home/repo" required />
              </div>
              <div class="studio-form-group">
                <label class="studio-label" for="gitBranch">Default Branch</label>
                <input type="text" class="studio-input" id="gitBranch" value="${wsCfg.defaultBranch}" placeholder="main" required />
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="studio-form-group">
                <label class="studio-label" for="gitSigningKey">Provenance Signing Key</label>
                <select class="studio-select" id="gitSigningKey">
                  <option value="">No key selected (unattested)</option>
                  ${keys.map((k) => `<option value="${k.id}" ${wsCfg.signingKeyId === k.id ? 'selected' : ''}>${k.name} (${k.type})</option>`).join('')}
                </select>
              </div>
              <div class="studio-form-group">
                <label class="studio-label" for="gitVaultPath">OpenBao Git Credentials Secret Path</label>
                <input type="text" class="studio-input" id="gitVaultPath" value="${wsCfg.openBaoTokenPath}" placeholder="secret/data/mesh/git" />
              </div>
            </div>

            <div style="display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap;">
              <button type="submit" class="primary-btn" style="height: 38px; padding: 0 20px; font-weight: 700;">💾 Save Parameters</button>
              <button type="button" class="studio-action-btn delete" id="btnClearWorkspace" style="width: auto; height: 38px; padding: 0 14px;">🧹 Clear Buffers</button>
              <button type="button" class="primary-btn" id="btnSwitchToEditor" style="background: var(--accent-cyan); height: 38px; padding: 0 18px; margin-left: auto;">⌨️ Open Modal Editor →</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function renderStudioEditor(
    files: any[],
    activeFile: any,
    gitState: any,
    vimMode: string,
    statusMsg: string,
    lineNumbersHtml: string
  ): string {
    return `
      <div class="studio-split-layout">
        <!-- Neovim Main Editor Panel -->
        <div class="neovim-panel">
          ${files.length === 0 ? `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--fg-dim); padding: 40px; text-align: center;">
              <span style="font-size: 2.4rem; margin-bottom: 8px;">⌨️</span>
              <div style="font-size: 1rem; font-weight: 700; color: var(--fg-strong); margin-bottom: 4px;">No Buffers Open</div>
              <p style="font-size: 0.82rem; color: var(--fg-muted); max-width: 420px; margin-bottom: 16px;">
                Create a new buffer or open files from your workspace directory to start editing with modal keybindings.
              </p>
              <div style="display: flex; gap: 8px;">
                <button type="button" class="primary-btn" id="btnEmptyNewBuffer" style="padding: 6px 18px;">+ New Buffer</button>
                <button type="button" class="studio-action-btn" id="btnGoToConfigFromEmpty" style="width: auto; padding: 6px 14px;">⚙️ Workspace Config</button>
              </div>
            </div>
          ` : `
            <div class="neovim-editor-body">
              <div class="line-number-gutter" id="neovimGutter">${lineNumbersHtml}</div>
              <textarea class="neovim-textarea" id="neovimEditor" spellcheck="false">${activeFile ? activeFile.content : ''}</textarea>
            </div>

            <!-- Statusline -->
            <div class="neovim-statusline">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="vim-mode-badge ${vimMode}">${vimMode}</span>
                <span style="color: var(--fg-strong);">${activeFile ? activeFile.path : ''} ${activeFile?.isModified ? '[+]' : ''}</span>
                <span style="color: var(--fg-dim);">[${activeFile ? activeFile.language : 'text'}]</span>
              </div>
              <div style="display: flex; align-items: center; gap: 12px;">
                <span id="neovimStatusMessage" style="color: var(--fg-muted);">${statusMsg}</span>
                <span id="neovimCursorPos" style="color: var(--fg-dim);">Ln 1, Col 1</span>
              </div>
            </div>

            <!-- Neovim Command Row -->
            <div class="neovim-command-row">
              <span style="font-weight: 700; margin-right: 6px;">:</span>
              <input type="text" class="neovim-command-input" id="neovimCommandInput" placeholder="Enter Vim command (e.g. w, wq, e <file>, git status, git commit -m &quot;...&quot;, git push, help)" />
            </div>
          `}
        </div>

        <!-- Git Sidebar Panel -->
        <div class="git-sidebar">
          <div class="git-panel-title">
            <span>Sovereign Git Workspace</span>
            <span class="security-badge ${gitState.remoteUrl ? 'secure' : 'local'}" style="font-size: 0.68rem;">${gitState.remoteUrl ? 'REMOTE SYNC' : 'LOCAL HOST'}</span>
          </div>

          <div style="display: flex; flex-direction: column; gap: 6px;">
            <div style="display: flex; justify-content: space-between; font-size: 0.78rem;">
              <span style="color: var(--fg-dim);">Branch:</span>
              <select id="gitBranchSelect" class="studio-select" style="padding: 2px 6px; font-size: 0.76rem; width: auto;">
                ${gitState.branches.map((b: string) => `<option value="${b}" ${b === gitState.currentBranch ? 'selected' : ''}>${b}</option>`).join('')}
              </select>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 0.74rem;">
              <span style="color: var(--fg-dim);">Remote:</span>
              <span style="color: var(--accent-cyan); overflow: hidden; text-overflow: ellipsis; max-width: 180px;" title="${gitState.remoteUrl || 'No remote URL set'}">
                ${gitState.remoteUrl || '(none)'}
              </span>
            </div>
          </div>

          <!-- Changed Files -->
          <div style="display: flex; flex-direction: column; gap: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 0.78rem; font-weight: 700; color: var(--fg-strong); text-transform: uppercase;">
                Working Changes (${files.filter((f) => f.isModified || f.isStaged).length})
              </span>
            </div>

            <div class="git-file-list">
              ${files.filter((f) => f.isModified || f.isStaged).length === 0 ? `
                <div style="font-size: 0.76rem; color: var(--fg-dim); font-style: italic; padding: 6px 0;">
                  Working tree clean. No unstaged changes.
                </div>
              ` : files.filter((f) => f.isModified || f.isStaged).map((f) => `
                <div class="git-file-row">
                  <div style="display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis;">
                    <span style="color: ${f.isStaged ? 'var(--accent-emerald)' : 'var(--accent-amber)'}; font-weight: 700;">
                      ${f.isStaged ? 'STAGED' : 'MOD'}
                    </span>
                    <span style="color: var(--fg-strong); font-size: 0.76rem;">${f.filename}</span>
                  </div>
                  <div>
                    ${f.isStaged ? `
                      <button type="button" class="studio-action-btn" data-unstage-path="${f.path}" title="Unstage file" style="width:auto; padding:0 6px; font-size:0.7rem;">- Unstage</button>
                    ` : `
                      <button type="button" class="studio-action-btn" data-stage-path="${f.path}" title="Stage file" style="width:auto; padding:0 6px; font-size:0.7rem;">+ Stage</button>
                    `}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Commit Box -->
          <div class="git-commit-box">
            <span style="font-size: 0.78rem; font-weight: 700; color: var(--fg-strong); text-transform: uppercase;">Commit & Provenance</span>
            <input type="text" class="studio-input" id="gitCommitMsg" placeholder="Commit message (e.g. feat: add PKI leaf)" style="font-size: 0.8rem;" />
            
            <label style="display: flex; align-items: center; gap: 6px; font-size: 0.74rem; color: var(--fg-muted); cursor: pointer;">
              <input type="checkbox" id="gitSignCheck" checked />
              <span>Sign with Ed25519 Provenance Key</span>
            </label>

            <div style="display: flex; gap: 6px;">
              <button type="button" class="primary-btn" id="btnGitCommit" style="flex: 1; padding: 6px 10px; font-size: 0.78rem;">Commit Staged</button>
              <button type="button" class="primary-btn" id="btnGitPush" style="background: var(--accent-purple); padding: 6px 10px; font-size: 0.78rem;" ${gitState.remoteUrl ? '' : 'disabled'}>Push</button>
            </div>
          </div>

          <!-- Commit History Log -->
          <div style="display: flex; flex-direction: column; gap: 8px;">
            <span style="font-size: 0.78rem; font-weight: 700; color: var(--fg-strong); text-transform: uppercase;">Commit Graph Log</span>
            <div class="git-history-list">
              ${gitState.commits.map((c: any) => `
                <div class="git-commit-item">
                  <div class="git-commit-header">
                    <span class="git-commit-hash">commit ${c.hash}</span>
                    <span style="font-size: 0.68rem; color: var(--fg-dim);">${c.timestamp}</span>
                  </div>
                  <div style="font-size: 0.78rem; color: var(--fg-strong); line-height: 1.3;">${c.message}</div>
                  <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.7rem; color: var(--fg-dim); margin-top: 2px;">
                    <span>${c.author}</span>
                    ${c.signedBy ? `<span class="security-badge secure" style="font-size: 0.62rem; padding: 1px 4px;">✓ SIGNED [${c.signedBy.slice(0, 15)}]</span>` : ''}
                  </div>
                </div>
              `).join('')}

              ${gitState.commits.length === 0 ? `
                <div style="font-size: 0.74rem; color: var(--fg-dim); font-style: italic; padding: 12px; text-align: center; border: 1px dashed var(--line-subtle); border-radius: var(--radius-xs);">
                  No commits recorded yet. Stage modified files and enter a commit message above to create a commit.
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function attachStudioEvents() {
    container.querySelectorAll('[data-studio-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        studioTab = btn.getAttribute('data-studio-tab') as any;
        updateView();
      });
    });

    container.querySelector('#btnSwitchToEditor')?.addEventListener('click', () => {
      studioTab = 'editor';
      updateView();
    });

    container.querySelector('#btnGoToConfigFromEmpty')?.addEventListener('click', () => {
      studioTab = 'config';
      updateView();
    });

    // Git Profile Controls
    container.querySelector('#btnToggleAddProfileForm')?.addEventListener('click', () => {
      const form = container.querySelector('#addProfileFormContainer') as HTMLElement;
      if (form) form.style.display = form.style.display === 'none' ? 'block' : 'none';
    });

    container.querySelector('#btnCancelAddProfile')?.addEventListener('click', () => {
      const form = container.querySelector('#addProfileFormContainer') as HTMLElement;
      if (form) form.style.display = 'none';
    });

    container.querySelector('#formAddGitProfile')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = (container.querySelector('#newProfId') as HTMLInputElement).value.trim();
      const name = (container.querySelector('#newProfName') as HTMLInputElement).value.trim();
      const provider = (container.querySelector('#newProfProvider') as HTMLSelectElement).value as any;
      const serverUrl = (container.querySelector('#newProfServerUrl') as HTMLInputElement).value.trim();
      const username = (container.querySelector('#newProfUsername') as HTMLInputElement).value.trim();
      const authorName = (container.querySelector('#newProfAuthorName') as HTMLInputElement).value.trim();
      const authorEmail = (container.querySelector('#newProfAuthorEmail') as HTMLInputElement).value.trim();
      const token = (container.querySelector('#newProfToken') as HTMLInputElement).value.trim() || undefined;
      const sshKeyPath = (container.querySelector('#newProfSshKey') as HTMLInputElement).value.trim() || undefined;

      gitProfileManager.addProfile({
        id,
        name,
        provider,
        serverUrl,
        username,
        authorName,
        authorEmail,
        token,
        sshKeyPath,
        isDefault: false,
      });

      alert(`✓ Git profile "${name}" registered successfully.`);
      updateView();
    });

    container.querySelectorAll('[data-activate-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-activate-profile')!;
        gitProfileManager.setActiveProfile(id);
        updateView();
      });
    });

    container.querySelectorAll('[data-test-profile]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-test-profile')!;
        const origText = btn.textContent;
        btn.textContent = 'Testing...';
        const res = await gitProfileManager.testProfileConnection(id);
        btn.textContent = origText;
        if (res.ok) {
          alert(`✓ ${res.message}${res.versionOrUser ? '\n' + res.versionOrUser : ''}`);
        } else {
          alert(`✗ Connection test failed: ${res.message}`);
        }
      });
    });

    container.querySelectorAll('[data-delete-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-profile')!;
        if (confirm(`Delete Git profile "${id}"?`)) {
          gitProfileManager.deleteProfile(id);
          updateView();
        }
      });
    });

    // Workspace Repository Controls
    container.querySelector('#btnOpenCloneModal')?.addEventListener('click', () => {
      const form = container.querySelector('#cloneRepoFormContainer') as HTMLElement;
      if (form) form.style.display = form.style.display === 'none' ? 'block' : 'none';
    });

    container.querySelector('#btnCancelClone')?.addEventListener('click', () => {
      const form = container.querySelector('#cloneRepoFormContainer') as HTMLElement;
      if (form) form.style.display = 'none';
    });

    container.querySelector('#formCloneRepo')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = (container.querySelector('#cloneUrlInput') as HTMLInputElement).value.trim();
      const profileId = (container.querySelector('#cloneProfileSelect') as HTMLSelectElement).value;
      const dest = (container.querySelector('#cloneDestDir') as HTMLInputElement).value.trim();
      const submitBtn = container.querySelector('#btnSubmitClone') as HTMLButtonElement;

      if (!url) return;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⚡ Cloning via host git...';
      }

      try {
        const cloneArgs = ['clone', url];
        if (dest) cloneArgs.push(dest);
        const res = await gitProfileManager.executeGit(cloneArgs, undefined, profileId);
        if (res.success) {
          alert(`✓ Repository cloned successfully and attached to workspace!\n${res.stdout || res.stderr || ''}`);
        } else {
          alert(`✗ Git clone failed (Exit code: ${res.exitCode}):\n${res.stderr || res.stdout}`);
        }
      } catch (err: any) {
        alert(`Error executing git clone: ${err.message || String(err)}`);
      } finally {
        updateView();
      }
    });

    container.querySelector('#btnOpenAddLocalRepo')?.addEventListener('click', () => {
      const path = prompt('Enter absolute or relative path to local Git repository (e.g. C:/Users/name/repo):');
      if (path && path.trim()) {
        const name = path.trim().split(/[\/\\]/).filter(Boolean).pop() || 'repo';
        const activeProf = gitProfileManager.getActiveProfile();
        gitProfileManager.addRepository({
          name,
          localPath: path.trim(),
          remoteUrl: '',
          profileId: activeProf.id,
          workspaceId: '',
          currentBranch: 'main',
          lastSyncedAt: new Date().toISOString(),
        });
        alert(`✓ Added repository "${name}" at ${path} to workspace.`);
        updateView();
      }
    });

    container.querySelectorAll('[data-switch-repo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-switch-repo')!;
        gitProfileManager.setActiveRepository(id);
        updateView();
      });
    });

    container.querySelectorAll('[data-sync-repo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-sync-repo')!;
        const repos = gitProfileManager.getRepositories();
        const repo = repos.find((r) => r.id === id);
        if (!repo) return;
        const origText = btn.textContent;
        btn.textContent = 'Pulling...';
        try {
          const res = await gitProfileManager.executeGit(['pull'], repo.localPath, repo.profileId);
          alert(res.success ? `✓ git pull succeeded:\n${res.stdout || res.stderr || 'Already up to date.'}` : `✗ git pull failed:\n${res.stderr || res.stdout}`);
        } catch (err: any) {
          alert(`git pull error: ${err.message || String(err)}`);
        } finally {
          btn.textContent = origText;
          updateView();
        }
      });
    });

    container.querySelectorAll('[data-remove-repo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-repo')!;
        if (confirm('Remove this repository from workspace tracking? (Local files will not be deleted)')) {
          gitProfileManager.removeRepository(id);
          updateView();
        }
      });
    });

    container.querySelector('#studioConfigForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const workspaceRoot = (container.querySelector('#wsRoot') as HTMLInputElement).value.trim();
      const defaultBranch = (container.querySelector('#gitBranch') as HTMLInputElement).value.trim();
      const signingKeyId = (container.querySelector('#gitSigningKey') as HTMLSelectElement).value;
      const openBaoTokenPath = (container.querySelector('#gitVaultPath') as HTMLInputElement).value.trim();

      codeStudio.updateWorkspaceConfig({
        workspaceRoot,
        defaultBranch,
        signingKeyId,
        openBaoTokenPath,
      });

      alert('Workspace & Git configuration saved.');
      studioTab = 'editor';
      updateView();
    });

    container.querySelector('#btnClearWorkspace')?.addEventListener('click', () => {
      if (confirm('Clear all open buffers from studio workspace?')) {
        codeStudio.clearWorkspace();
      }
    });

    const editor = container.querySelector('#neovimEditor') as HTMLTextAreaElement;
    const gutter = container.querySelector('#neovimGutter') as HTMLElement;
    const cmdInput = container.querySelector('#neovimCommandInput') as HTMLInputElement;
    const cursorPos = container.querySelector('#neovimCursorPos') as HTMLElement;

    // Buffer switcher
    container.querySelectorAll('[data-file-path]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const path = tab.getAttribute('data-file-path')!;
        codeStudio.setActiveFile(path);
      });
    });

    container.querySelectorAll('[data-close-file]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const path = btn.getAttribute('data-close-file')!;
        codeStudio.closeFile(path);
      });
    });

    // New Buffer button
    const handleNewBuffer = () => {
      const name = prompt('Enter new file path (e.g. src/index.ts or config/app.json):');
      if (name && name.trim()) {
        codeStudio.createNewFile(name.trim(), '// Sovereign File Created in Mesh Studio\n');
        studioTab = 'editor';
        updateView();
      }
    };

    container.querySelector('#btnNewBuffer')?.addEventListener('click', handleNewBuffer);
    container.querySelector('#btnEmptyNewBuffer')?.addEventListener('click', handleNewBuffer);

    // Quick save button
    container.querySelector('#btnStudioSave')?.addEventListener('click', () => {
      codeStudio.saveActiveFile();
    });

    // Editor typing & sync
    if (editor) {
      editor.addEventListener('input', () => {
        codeStudio.updateActiveContent(editor.value);
        const lines = editor.value.split('\n');
        gutter.innerHTML = Array.from({ length: Math.max(lines.length, 1) }, (_, i) => `<div>${i + 1}</div>`).join('');
      });

      editor.addEventListener('scroll', () => {
        gutter.scrollTop = editor.scrollTop;
      });

      const updateCursor = () => {
        const textBeforeCursor = editor.value.substring(0, editor.selectionStart);
        const line = textBeforeCursor.split('\n').length;
        const col = textBeforeCursor.split('\n').pop()!.length + 1;
        if (cursorPos) cursorPos.textContent = `Ln ${line}, Col ${col}`;
      };
      editor.addEventListener('keyup', updateCursor);
      editor.addEventListener('click', updateCursor);

      editor.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          codeStudio.setVimMode('NORMAL');
        } else if (codeStudio.getVimMode() === 'NORMAL') {
          if (e.key === 'i') {
            e.preventDefault();
            codeStudio.setVimMode('INSERT');
          } else if (e.key === ':') {
            e.preventDefault();
            codeStudio.setVimMode('COMMAND');
            cmdInput?.focus();
          } else if (e.key === 'v') {
            e.preventDefault();
            codeStudio.setVimMode('VISUAL');
          }
        }
      });
    }

    if (cmdInput) {
      cmdInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = cmdInput.value;
          cmdInput.value = '';
          codeStudio.executeVimCommand(val);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cmdInput.value = '';
          codeStudio.setVimMode('NORMAL');
          editor?.focus();
        }
      });
    }

    const branchSelect = container.querySelector('#gitBranchSelect') as HTMLSelectElement;
    branchSelect?.addEventListener('change', () => {
      codeStudio.switchBranch(branchSelect.value);
    });

    container.querySelectorAll('[data-stage-path]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-stage-path')!;
        codeStudio.stageFile(path);
      });
    });

    container.querySelectorAll('[data-unstage-path]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-unstage-path')!;
        codeStudio.unstageFile(path);
      });
    });

    const commitInput = container.querySelector('#gitCommitMsg') as HTMLInputElement;
    const signCheck = container.querySelector('#gitSignCheck') as HTMLInputElement;
    container.querySelector('#btnGitCommit')?.addEventListener('click', () => {
      const msg = commitInput?.value.trim() || 'WIP commit from baked Neovim';
      const shouldSign = signCheck?.checked ?? true;
      const res = codeStudio.commit(msg, shouldSign);
      if (res && commitInput) commitInput.value = '';
    });

    container.querySelector('#btnGitPush')?.addEventListener('click', () => {
      codeStudio.pushToRemote();
    });
  }

  codeStudio.subscribe(updateView);
  updateView();

  return container;
}

// ==============================================================================
// Sovereign Trust Manager & OpenBao View
// ==============================================================================

function renderTrustManagerView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'trust-view';

  let activeTab: 'certs' | 'secrets' | 'policies' | 'keys' | 'config' = trustManager.getBaoConfig().isConnected ? 'policies' : 'config';
  let selectedScopePrefix: string = '';
  let selectedPolicyName: string = 'mesh-operator';

  function updateView() {
    const certs = trustManager.getCertificates();
    const secrets = trustManager.getSecrets();
    const keys = trustManager.getKeys();
    const baoConfig = trustManager.getBaoConfig();
    const token = trustManager.getTokenSelf();
    const policies = trustManager.getPolicies();
    const scopes = trustManager.getMappedScopes();

    container.innerHTML = `
      <div class="trust-header">
        <div>
          <h1 style="font-size: 1.4rem; font-weight: 700; color: var(--fg-strong); display: flex; align-items: center; gap: 8px;">
            <span>🔐</span> Sovereign PKI & OpenBao Trust Manager
          </h1>
          <p style="color: var(--fg-muted); font-size: 0.84rem; margin-top: 4px;">
            OpenBao secrets vault with dynamic policy-derived KV-v2 paths, Private Root CA leaf certificates, and Ed25519 signing keys.
          </p>
        </div>
        <div class="trust-tabs">
          <button type="button" class="trust-tab-btn ${activeTab === 'config' ? 'active' : ''}" data-trust-tab="config">
            ⚙️ Configuration
          </button>
          <button type="button" class="trust-tab-btn ${activeTab === 'secrets' ? 'active' : ''}" data-trust-tab="secrets">
            🗝️ OpenBao Secrets (${secrets.length})
          </button>
          <button type="button" class="trust-tab-btn ${activeTab === 'policies' ? 'active' : ''}" data-trust-tab="policies">
            🗺️ Policy & Path Map (${scopes.length})
          </button>
          <button type="button" class="trust-tab-btn ${activeTab === 'certs' ? 'active' : ''}" data-trust-tab="certs">
            🛡️ Leaf Certs & CA (${certs.length})
          </button>
          <button type="button" class="trust-tab-btn ${activeTab === 'keys' ? 'active' : ''}" data-trust-tab="keys">
            🔑 Keyring (${keys.length})
          </button>
        </div>
      </div>

      <!-- Tab Content -->
      <div id="trustTabContent" style="display: flex; flex-direction: column; gap: 20px;">
        ${activeTab === 'config' ? renderConfigTab(baoConfig) : ''}
        ${activeTab === 'secrets' ? renderSecretsTab(secrets, baoConfig, scopes) : ''}
        ${activeTab === 'policies' ? renderPoliciesTab(token, policies, scopes) : ''}
        ${activeTab === 'certs' ? renderCertsTab(certs) : ''}
        ${activeTab === 'keys' ? renderKeysTab(keys) : ''}
      </div>
    `;

    attachTrustEvents();
  }

  function renderCertsTab(certs: PkiCertificate[]): string {
    const baoConfig = trustManager.getBaoConfig();
    return `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;">
        <div class="trust-card" style="padding: 12px 16px;">
          <span style="font-size: 0.74rem; color: var(--fg-dim); text-transform: uppercase;">Private Root CA</span>
          <span style="font-size: 1.1rem; font-weight: 700; color: var(--accent-emerald);">Internal Substrate</span>
        </div>
        <div class="trust-card" style="padding: 12px 16px;">
          <span style="font-size: 0.74rem; color: var(--fg-dim); text-transform: uppercase;">FleetMDM Distribution</span>
          <span style="font-size: 1.1rem; font-weight: 700; color: var(--accent-blue);">${certs.length} Leaf Certs</span>
        </div>
        <div class="trust-card" style="padding: 12px 16px;">
          <span style="font-size: 0.74rem; color: var(--fg-dim); text-transform: uppercase;">OpenBao PKI Engine</span>
          <span style="font-size: 1.1rem; font-weight: 700; color: ${baoConfig.isConnected ? 'var(--accent-emerald)' : 'var(--fg-dim)'};">${baoConfig.isConnected ? 'CONNECTED' : 'DISCONNECTED'}</span>
        </div>
      </div>

      <div class="trust-card" style="background: rgba(88, 166, 255, 0.04); border-color: rgba(88, 166, 255, 0.25);">
        <div class="trust-card-header">
          <span class="trust-card-title">📜 Issue Leaf Certificate (simulated demo)</span>
          <span class="security-badge secure">ECDSA P-256</span>
        </div>
        <form id="issueCertForm" style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 12px; align-items: flex-end;">
          <div class="studio-form-group">
            <label class="studio-label" for="certCommonName">Common Name (CN)</label>
            <input type="text" class="studio-input" id="certCommonName" required placeholder="e.g. jellyfin.mesh.internal or *.mesh.internal" />
          </div>
          <div class="studio-form-group">
            <label class="studio-label" for="certSans">Subject Alternative Names (SANs, comma separated)</label>
            <input type="text" class="studio-input" id="certSans" placeholder="e.g. localhost, 127.0.0.1, 192.168.1.100" />
          </div>
          <button type="submit" class="primary-btn" style="height: 38px; white-space: nowrap;">+ Issue Demo Certificate (simulated)</button>
        </form>
        <p style="font-size: 0.74rem; color: var(--fg-dim); margin: 10px 0 0;">⚠️ Simulated demo: this creates a placeholder record with random serial and fingerprint values. It does not generate keys or call OpenBao PKI, so it is not a real certificate.</p>
      </div>

      <div class="trust-grid">
        ${certs.map((c) => `
          <div class="trust-card">
            <div class="trust-card-header">
              <span class="trust-card-title">${c.subject}</span>
              <span class="security-badge ${c.deliveryMethod === 'FleetMDM' ? 'enterprise' : 'secure'}">${c.deliveryMethod}</span>
            </div>

            <div class="trust-kv-table">
              <div class="trust-kv-row">
                <span class="trust-kv-key">Issuer:</span>
                <span class="trust-kv-val">${c.issuer}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Serial:</span>
                <span class="trust-kv-val">${c.serialNumber}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Algorithm:</span>
                <span class="trust-kv-val">${c.keyAlgorithm} (${c.keySize} bit)</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Validity:</span>
                <span class="trust-kv-val">${c.validFrom} → ${c.validTo}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">SANs:</span>
                <span class="trust-kv-val">${c.sanList.join(', ')}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">SHA-256 Fingerprint:</span>
                <span class="trust-kv-val" style="font-size: 0.68rem; color: var(--accent-purple);">${c.fingerprintSha256}</span>
              </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 6px;">
              <span class="security-badge ${c.status === 'valid' ? 'secure' : 'insecure'}" style="font-size: 0.7rem;">STATUS: ${c.status.toUpperCase()}</span>
              <button type="button" class="studio-action-btn" data-copy-cert="${c.fingerprintSha256}" title="Copy SHA-256 Fingerprint" style="width: auto; padding: 2px 8px; font-size: 0.72rem;">📋 Copy Fingerprint</button>
            </div>
          </div>
        `).join('')}

        ${certs.length === 0 ? `
          <div class="trust-card" style="grid-column: 1 / -1; text-align: center; color: var(--fg-dim); padding: 32px;">
            <span>No leaf certificates issued yet. Issue a certificate using the form above.</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderPoliciesTab(token: OpenBaoTokenSelf | null, policies: OpenBaoPolicy[], scopes: MappedKvScope[]): string {
    if (!token) {
      return `
        <div class="trust-card" style="text-align: center; padding: 48px 24px; max-width: 640px; margin: 20px auto;">
          <div style="font-size: 2.2rem; margin-bottom: 12px;">🗺️</div>
          <h2 style="font-size: 1.15rem; font-weight: 700; color: var(--fg-strong); margin-bottom: 8px;">No OpenBao Session Active</h2>
          <p style="color: var(--fg-muted); font-size: 0.86rem; line-height: 1.5; margin-bottom: 20px;">
            To inspect token identity, read dynamic ACL policies, and map authorized KV-v2 paths, configure your OpenBao endpoint and authentication token.
          </p>
          <button type="button" class="primary-btn" id="btnGoToConfig" style="padding: 8px 22px; font-size: 0.84rem;">
            ⚙️ Open Configuration & Connection Panel
          </button>
        </div>
      `;
    }

    const currentPolicy = policies.find((p) => p.name === selectedPolicyName) || policies[0];

    return `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
        <!-- Token Identity Card -->
        <div class="trust-card">
          <div class="trust-card-header">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.2rem;">🎫</span>
              <span class="trust-card-title">Token Identity & Policy Binding (lookup-self)</span>
            </div>
            <span class="security-badge secure">AUTHENTICATED</span>
          </div>

          <div class="trust-kv-table">
            <div class="trust-kv-row">
              <span class="trust-kv-key">Display Name:</span>
              <span class="trust-kv-val" style="color:var(--accent-cyan); font-weight:700;">${token.displayName}</span>
            </div>
            <div class="trust-kv-row">
              <span class="trust-kv-key">Token ID:</span>
              <span class="trust-kv-val" style="font-size:0.7rem;">${token.id.slice(0, 10)}••••••••••••</span>
            </div>
            <div class="trust-kv-row">
              <span class="trust-kv-key">TTL Remaining:</span>
              <span class="trust-kv-val">${Math.round(token.ttl / 3600)} hours (${token.renewable ? 'Renewable' : 'Fixed'})</span>
            </div>
            <div class="trust-kv-row">
              <span class="trust-kv-key">Assigned Policies:</span>
              <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                ${token.policies.map((p) => `<span class="cap-pill sudo" style="cursor:pointer;" data-select-policy="${p}">${p}</span>`).join('')}
              </div>
            </div>
          </div>

          <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
            <span style="font-size: 0.72rem; color: var(--fg-dim);">${trustManager.getLastFetchStatus()}</span>
            <button type="button" class="primary-btn" id="btnRefreshPolicies" style="padding: 4px 12px; font-size: 0.75rem;">🔄 Refresh Policies & Map Paths</button>
          </div>
        </div>

        <!-- Policy Dynamic Mapper Card -->
        <div class="trust-card">
          <div class="trust-card-header">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.2rem;">📜</span>
              <span class="trust-card-title">Policy ACL Rules: <strong>${currentPolicy ? currentPolicy.name : selectedPolicyName}</strong></span>
            </div>
            <select class="studio-select" id="policySelectDropdown" style="padding: 2px 8px; font-size: 0.75rem; width: auto;">
              ${policies.map((p) => `<option value="${p.name}" ${p.name === selectedPolicyName ? 'selected' : ''}>${p.name} (${p.rules.length} rules)</option>`).join('')}
            </select>
          </div>

          <textarea class="policy-hcl-viewer" readonly spellcheck="false">${currentPolicy ? currentPolicy.hcl : '// No policy definition loaded'}</textarea>
          <span style="font-size: 0.7rem; color: var(--fg-dim);">Parsed ${currentPolicy?.rules.length || 0} ACL rule blocks from OpenBao engine.</span>
        </div>
      </div>

      <!-- Mapped KV-v2 Path Scopes -->
      <div class="trust-card">
        <div class="trust-card-header">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 1.2rem;">🗺️</span>
            <span class="trust-card-title">Mapped KV-v2 Path Scopes (Derived from Token Policies)</span>
          </div>
          <span class="security-badge internal">${scopes.length} Accessible Scopes</span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-top: 4px;">
          ${scopes.map((scope) => `
            <div class="scope-card">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-family: var(--font-mono); font-weight: 700; color: var(--accent-cyan); font-size: 0.86rem;">${scope.displayPath}</span>
                <span class="security-badge secure" style="font-size: 0.65rem;">Mount: ${scope.mount}</span>
              </div>

              <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                ${scope.capabilities.map((c) => `
                  <span class="cap-pill ${c === 'create' || c === 'update' ? 'write' : c === 'delete' ? 'delete' : c === 'sudo' ? 'sudo' : ''}">${c}</span>
                `).join('')}
              </div>

              <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.72rem; color: var(--fg-dim); margin-top: 4px;">
                <span>Source: <strong>${scope.sourcePolicy}</strong></span>
                <span>${scope.itemCount} secrets loaded</span>
              </div>

              <div style="display: flex; gap: 6px; margin-top: 6px;">
                <button type="button" class="studio-action-btn" data-jump-scope="${scope.pathPrefix}" style="flex:1; padding: 4px 8px; font-size: 0.74rem;">🔍 Browse Scope</button>
                <button type="button" class="primary-btn" data-fetch-scope="${scope.id}" style="padding: 4px 10px; font-size: 0.74rem;">🔄 Fetch Secrets</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderSecretsTab(secrets: OpenBaoSecret[], config: OpenBaoConfig, scopes: MappedKvScope[]): string {
    const filteredSecrets = selectedScopePrefix
      ? secrets.filter((s) => s.path.startsWith(selectedScopePrefix))
      : secrets;

    return `
      ${!config.isConnected ? `
        <div class="trust-card" style="padding: 12px 18px; border-left: 3px solid var(--accent-amber); display: flex; justify-content: space-between; align-items: center;">
          <div>
            <span style="font-weight: 700; color: var(--accent-amber); font-size: 0.84rem;">⚠️ Disconnected from OpenBao:</span>
            <span style="color: var(--fg-muted); font-size: 0.8rem; margin-left: 6px;">Connect on the Configuration panel to read and write live secrets.</span>
          </div>
          <button type="button" class="studio-action-btn" id="btnGoToConfigFromSecrets" style="width: auto; padding: 4px 12px; font-size: 0.74rem;">Configure</button>
        </div>
      ` : ''}

      <div class="trust-card" style="padding: 12px 18px; display: flex; flex-direction: row; justify-content: space-between; align-items: center;">
        <div style="display: flex; align-items: center; gap: 10px;">
          <span style="font-size: 1.4rem;">🗝️</span>
          <div>
            <div style="font-weight: 700; color: var(--fg-strong); font-size: 0.88rem;">OpenBao KV-v2 Secret Engine Substrate</div>
            <div style="color: var(--fg-dim); font-size: 0.75rem;">Endpoint: ${config.endpoint} ${config.namespace ? `| Namespace: ${config.namespace}` : ''}</div>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="security-badge ${config.isConnected ? 'secure' : 'internal'}">${config.isConnected ? 'CONNECTED' : 'DISCONNECTED'}</span>
          <button type="button" class="primary-btn" id="btnFetchAllSecrets" style="padding: 4px 12px; font-size: 0.76rem;" ${config.isConnected ? '' : 'disabled'}>🔄 Fetch All from OpenBao</button>
        </div>
      </div>

      <!-- Mapped Scope Quick Filters -->
      <div class="trust-card" style="padding: 10px 16px; gap: 8px;">
        <span style="font-size: 0.72rem; color: var(--fg-dim); font-weight: 700; text-transform: uppercase;">Mapped Policy Scopes:</span>
        <div class="scope-filter-bar">
          <button type="button" class="scope-filter-chip ${selectedScopePrefix === '' ? 'active' : ''}" data-filter-scope="">
            🌐 All Scopes (${secrets.length})
          </button>
          ${scopes.map((sc) => `
            <button type="button" class="scope-filter-chip ${selectedScopePrefix === sc.pathPrefix ? 'active' : ''}" data-filter-scope="${sc.pathPrefix}">
              📁 ${sc.displayPath} (${secrets.filter((s) => s.path.startsWith(sc.pathPrefix)).length})
            </button>
          `).join('')}
        </div>
      </div>

      <div class="trust-card">
        <div class="trust-card-header">
          <span class="trust-card-title">+ Inject / Update Secret in OpenBao</span>
          <span class="security-badge internal">KV-v2</span>
        </div>
        <form id="writeSecretForm" style="display: flex; flex-direction: column; gap: 10px;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="studio-form-group">
              <label class="studio-label" for="secretPath">Secret Path (relative to root/mesh)</label>
              <input type="text" class="studio-input" id="secretPath" required placeholder="e.g. mesh/matrix/bot-token or homelab/redis-auth" value="${selectedScopePrefix ? selectedScopePrefix + '/' : ''}" />
            </div>
            <div class="studio-form-group">
              <label class="studio-label" for="secretKey">Key Name</label>
              <input type="text" class="studio-input" id="secretKey" required placeholder="e.g. password or token" />
            </div>
          </div>
          <div class="studio-form-group">
            <label class="studio-label" for="secretVal">Secret Value</label>
            <input type="password" class="studio-input" id="secretVal" required placeholder="Enter confidential value..." />
          </div>
          <button type="submit" class="primary-btn" style="height: 36px; align-self: flex-start; padding: 0 20px;">Save Secret to OpenBao</button>
        </form>
      </div>

      <div class="trust-grid">
        ${filteredSecrets.map((sec) => `
          <div class="trust-card">
            <div class="trust-card-header">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="color: var(--accent-cyan); font-weight: 700; font-family: var(--font-mono); font-size: 0.84rem;">${sec.path}</span>
                <span class="security-badge internal" style="font-size: 0.65rem;">v${sec.version}</span>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <button type="button" class="studio-action-btn" data-fetch-single="${sec.path}" title="Fetch latest version from OpenBao">🔄</button>
                <button type="button" class="studio-action-btn delete" data-delete-secret="${sec.path}" title="Delete secret">🗑️</button>
              </div>
            </div>

            <div class="trust-kv-table">
              <div class="trust-kv-row">
                <span class="trust-kv-key">Created:</span>
                <span class="trust-kv-val">${new Date(sec.createdAt).toLocaleString()}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Lease TTL:</span>
                <span class="trust-kv-val">${sec.ttl}</span>
              </div>
            </div>

            <div style="display: flex; flex-direction: column; gap: 6px; margin-top: 6px;">
              <span style="font-size: 0.72rem; color: var(--fg-dim); text-transform: uppercase; font-weight: 700;">Confidential Payload:</span>
              ${Object.entries(sec.data).map(([k, v]) => `
                <div style="display: flex; justify-content: space-between; align-items: center; background: #0a0e14; padding: 6px 10px; border-radius: var(--radius-xs); border: 1px solid var(--line-subtle);">
                  <span style="font-family: var(--font-mono); font-size: 0.76rem; color: var(--fg-strong);">${k}:</span>
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <span class="secret-mask-val" data-secret-raw="${v}" data-masked="true">••••••••••••</span>
                    <button type="button" class="studio-action-btn btn-toggle-mask" style="font-size: 0.7rem; width: auto; padding: 2px 6px;">👁️ Reveal</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('')}

        ${filteredSecrets.length === 0 ? `
          <div class="trust-card" style="grid-column: 1 / -1; text-align: center; color: var(--fg-dim); padding: 32px;">
            <span>No secrets loaded under this scope filter. Click "Fetch All from OpenBao" or add a secret using the form above.</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderKeysTab(keys: CryptographicKey[]): string {
    return `
      <div class="trust-card" style="background: rgba(163, 113, 247, 0.04); border-color: rgba(163, 113, 247, 0.25);">
        <div class="trust-card-header">
          <span class="trust-card-title">🔑 Generate Ed25519 Provenance Signer Key</span>
          <span class="security-badge internal">HAL-fm Ledger</span>
        </div>
        <form id="generateKeyForm" style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 12px; align-items: flex-end;">
          <div class="studio-form-group">
            <label class="studio-label" for="keyName">Key Identifier Name</label>
            <input type="text" class="studio-input" id="keyName" required placeholder="e.g. Swarm Agent Substrate Signer" />
          </div>
          <div class="studio-form-group">
            <label class="studio-label" for="keyPurpose">Intended Purpose</label>
            <input type="text" class="studio-input" id="keyPurpose" required placeholder="e.g. Sign CloudEvents and Git Commits" />
          </div>
          <button type="submit" class="primary-btn" style="height: 38px; white-space: nowrap;">+ Generate Ed25519 Key</button>
        </form>
      </div>

      <div class="trust-grid">
        ${keys.map((k) => `
          <div class="trust-card">
            <div class="trust-card-header">
              <span class="trust-card-title">${k.name}</span>
              <span class="security-badge secure">${k.type}</span>
            </div>

            <div class="trust-kv-table">
              <div class="trust-kv-row">
                <span class="trust-kv-key">Status:</span>
                <span class="trust-kv-val" style="color: var(--accent-emerald); font-weight: 700;">${k.status.toUpperCase()}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Purpose:</span>
                <span class="trust-kv-val">${k.purpose}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Public Key:</span>
                <span class="trust-kv-val" style="font-size: 0.68rem; color: var(--accent-cyan);">${k.publicKey}</span>
              </div>
              <div class="trust-kv-row">
                <span class="trust-kv-key">Created Date:</span>
                <span class="trust-kv-val">${k.createdAt}</span>
              </div>
            </div>

            <div style="display: flex; justify-content: flex-end; margin-top: 6px;">
              <button type="button" class="studio-action-btn" data-copy-key="${k.publicKey}" title="Copy Public Key" style="width: auto; padding: 2px 8px; font-size: 0.72rem;">📋 Copy Public Key</button>
            </div>
          </div>
        `).join('')}
        ${keys.length === 0 ? `
          <div class="trust-card" style="grid-column: 1 / -1; text-align: center; color: var(--fg-dim); padding: 32px;">
            <span>No cryptographic keys generated yet. Use the form above to generate an Ed25519 signing key for HAL-fm ledger attestation.</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderConfigTab(config: OpenBaoConfig): string {
    const isConn = config.isConnected;
    const statusMsg = trustManager.getLastFetchStatus();
    const token = trustManager.getTokenSelf();

    return `
      <!-- Connection Status Overview -->
      <div class="trust-card" style="padding: 16px 20px; border-left: 4px solid ${isConn ? 'var(--accent-emerald)' : 'var(--accent-blue)'};">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
          <div style="display: flex; align-items: center; gap: 12px;">
            <span style="font-size: 1.6rem;">${isConn ? '🟢' : '⚪'}</span>
            <div>
              <div style="font-size: 0.96rem; font-weight: 700; color: var(--fg-strong);">
                ${isConn ? 'OpenBao Vault Connected' : 'OpenBao Vault Disconnected'}
              </div>
              <div style="font-size: 0.78rem; color: var(--fg-dim); margin-top: 2px;">
                ${statusMsg}
              </div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="security-badge ${isConn ? 'secure' : 'internal'}">
              ${isConn ? 'LIVE SESSION' : 'OFFLINE'}
            </span>
            ${token ? `<span class="security-badge enterprise">${token.displayName}</span>` : ''}
          </div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; align-items: start;">
        <!-- Configuration Form -->
        <div class="trust-card">
          <div class="trust-card-header">
            <span class="trust-card-title">⚙️ Endpoint & Authentication Parameters</span>
            <span class="security-badge secure">SOVEREIGN TRUST</span>
          </div>

          <form id="openBaoConfigForm" style="display: flex; flex-direction: column; gap: 14px;">
            <div class="studio-form-group">
              <label class="studio-label" for="cfgEndpoint">OpenBao Server Endpoint URL</label>
              <input type="url" class="studio-input" id="cfgEndpoint" value="${config.endpoint}" placeholder="http://127.0.0.1:8200" required />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="cfgToken">Client Authentication Token</label>
              <div style="display: flex; gap: 8px;">
                <input type="password" class="studio-input" id="cfgToken" value="${config.token}" placeholder="s.xxxx or root token" style="flex: 1;" />
                <button type="button" class="studio-action-btn" id="btnToggleTokenVisibility" style="width: auto; padding: 0 12px; font-size: 0.76rem;">👁️ Reveal</button>
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="studio-form-group">
                <label class="studio-label" for="cfgNamespace">Namespace Scope (optional)</label>
                <input type="text" class="studio-input" id="cfgNamespace" value="${config.namespace}" placeholder="root or leave blank" />
              </div>

              <div class="studio-form-group">
                <label class="studio-label" for="cfgAuthMethod">Auth Method</label>
                <select class="studio-select" id="cfgAuthMethod">
                  <option value="token" ${config.authMethod === 'token' ? 'selected' : ''}>Vault Token (X-Vault-Token)</option>
                  <option value="approle" ${config.authMethod === 'approle' ? 'selected' : ''}>AppRole (Role ID & Secret ID)</option>
                  <option value="cert" ${config.authMethod === 'cert' ? 'selected' : ''}>TLS Client Certificate (mTLS)</option>
                </select>
              </div>
            </div>

            <div style="display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap;">
              <button type="button" class="primary-btn" id="btnConnectOpenBao" style="height: 38px; padding: 0 18px; font-weight: 700;">
                🔌 Connect & Discover Policies
              </button>
              <button type="submit" class="studio-action-btn" id="btnSaveConfig" style="height: 38px; padding: 0 16px;">
                💾 Save Parameters
              </button>
              <button type="button" class="studio-action-btn delete" id="btnClearConfig" style="height: 38px; padding: 0 14px;">
                Reset
              </button>
            </div>
          </form>
        </div>

        <!-- Quick Start / Integration Guide Card -->
        <div class="trust-card">
          <div class="trust-card-header">
            <span class="trust-card-title">📖 OpenBao Substrate Integration</span>
            <span class="security-badge internal">LOCAL / HOMELAB</span>
          </div>

          <div style="display: flex; flex-direction: column; gap: 12px; font-size: 0.8rem; color: var(--fg-muted); line-height: 1.5;">
            <div>
              <strong style="color: var(--fg-strong);">1. Run Local Dev OpenBao or HashiCorp Vault:</strong>
              <pre style="background: #0a0e14; padding: 8px 10px; border-radius: var(--radius-xs); border: 1px solid var(--line-subtle); color: var(--accent-cyan); font-family: var(--font-mono); margin-top: 4px; font-size: 0.74rem;">openbao server -dev
# or: vault server -dev</pre>
            </div>

            <div>
              <strong style="color: var(--fg-strong);">2. Provide Client Token:</strong>
              <p style="margin-top: 2px;">
                Copy the <code>Root Token</code> output from the console, paste it into the field on the left, and click <strong>Connect & Discover Policies</strong>.
              </p>
            </div>

            <div>
              <strong style="color: var(--fg-strong);">3. Zero Fake Data / True Discovery:</strong>
              <p style="margin-top: 2px;">
                The Trust Manager queries <code>/v1/auth/token/lookup-self</code> to read your real token privileges, parses all assigned ACL policy HCL rules, and automatically maps real KV-v2 mounts.
              </p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function attachTrustEvents() {
    container.querySelectorAll('[data-trust-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-trust-tab') as any;
        updateView();
      });
    });

    // Policy Tab Events
    container.querySelector('#btnRefreshPolicies')?.addEventListener('click', async () => {
      const btn = container.querySelector('#btnRefreshPolicies') as HTMLButtonElement;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Refreshing...';
      }
      await trustManager.refreshPoliciesAndKvPaths();
      updateView();
    });

    const policySelect = container.querySelector('#policySelectDropdown') as HTMLSelectElement;
    policySelect?.addEventListener('change', () => {
      selectedPolicyName = policySelect.value;
      updateView();
    });

    container.querySelectorAll('[data-select-policy]').forEach((pill) => {
      pill.addEventListener('click', () => {
        selectedPolicyName = pill.getAttribute('data-select-policy')!;
        updateView();
      });
    });

    container.querySelectorAll('[data-jump-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedScopePrefix = btn.getAttribute('data-jump-scope')!;
        activeTab = 'secrets';
        updateView();
      });
    });

    container.querySelectorAll('[data-fetch-scope]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const scopeId = btn.getAttribute('data-fetch-scope')!;
        const scopes = trustManager.getMappedScopes();
        const sc = scopes.find((s) => s.id === scopeId);
        if (sc) {
          (btn as HTMLButtonElement).disabled = true;
          (btn as HTMLButtonElement).textContent = 'Fetching...';
          await trustManager.fetchSecretsForScope(sc);
          updateView();
        }
      });
    });

    // Secrets Tab Scope Filters & Dynamic Fetching
    container.querySelectorAll('[data-filter-scope]').forEach((chip) => {
      chip.addEventListener('click', () => {
        selectedScopePrefix = chip.getAttribute('data-filter-scope')!;
        updateView();
      });
    });

    container.querySelector('#btnFetchAllSecrets')?.addEventListener('click', async () => {
      const btn = container.querySelector('#btnFetchAllSecrets') as HTMLButtonElement;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Fetching from OpenBao...';
      }
      const scopes = trustManager.getMappedScopes();
      for (const sc of scopes) {
        await trustManager.fetchSecretsForScope(sc);
      }
      updateView();
    });

    container.querySelectorAll('[data-fetch-single]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const path = btn.getAttribute('data-fetch-single')!;
        (btn as HTMLButtonElement).textContent = '⏳';
        await trustManager.fetchSecretByPath(path);
        updateView();
      });
    });

    const issueForm = container.querySelector('#issueCertForm') as HTMLFormElement;
    if (issueForm) {
      issueForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const cn = (container.querySelector('#certCommonName') as HTMLInputElement).value.trim();
        const sansRaw = (container.querySelector('#certSans') as HTMLInputElement).value.trim();
        const sans = sansRaw ? sansRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];

        trustManager.issueLeafCertificate(cn, sans);
        issueForm.reset();
      });
    }

    const writeForm = container.querySelector('#writeSecretForm') as HTMLFormElement;
    if (writeForm) {
      writeForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const path = (container.querySelector('#secretPath') as HTMLInputElement).value.trim();
        const key = (container.querySelector('#secretKey') as HTMLInputElement).value.trim();
        const val = (container.querySelector('#secretVal') as HTMLInputElement).value.trim();

        trustManager.setSecret(path, { [key]: val });
        writeForm.reset();
      });
    }

    const genKeyForm = container.querySelector('#generateKeyForm') as HTMLFormElement;
    if (genKeyForm) {
      genKeyForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = (container.querySelector('#keyName') as HTMLInputElement).value.trim();
        const purpose = (container.querySelector('#keyPurpose') as HTMLInputElement).value.trim();

        trustManager.generateSigningKey(name, purpose);
        genKeyForm.reset();
      });
    }

    const configForm = container.querySelector('#openBaoConfigForm') as HTMLFormElement;
    if (configForm) {
      configForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const endpoint = (container.querySelector('#cfgEndpoint') as HTMLInputElement).value.trim();
        const namespace = (container.querySelector('#cfgNamespace') as HTMLInputElement).value.trim();
        const authMethod = (container.querySelector('#cfgAuthMethod') as HTMLSelectElement).value as any;
        const token = (container.querySelector('#cfgToken') as HTMLInputElement).value.trim();

        trustManager.updateBaoConfig({ endpoint, namespace, authMethod, token });
        alert('OpenBao configuration updated and recorded to Provenance Ledger.');
      });
    }

    container.querySelector('#btnConnectOpenBao')?.addEventListener('click', async () => {
      const btn = container.querySelector('#btnConnectOpenBao') as HTMLButtonElement;
      const endpoint = (container.querySelector('#cfgEndpoint') as HTMLInputElement).value.trim();
      const namespace = (container.querySelector('#cfgNamespace') as HTMLInputElement).value.trim();
      const authMethod = (container.querySelector('#cfgAuthMethod') as HTMLSelectElement).value as any;
      const token = (container.querySelector('#cfgToken') as HTMLInputElement).value.trim();

      trustManager.updateBaoConfig({ endpoint, namespace, authMethod, token });

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Connecting & Inspecting...';
      }

      const res = await trustManager.testAndDiscover();
      if (res.ok) {
        activeTab = 'policies';
        updateView();
      } else {
        updateView();
        alert(res.message);
      }
    });

    container.querySelector('#btnToggleTokenVisibility')?.addEventListener('click', () => {
      const tokenInput = container.querySelector('#cfgToken') as HTMLInputElement;
      const btn = container.querySelector('#btnToggleTokenVisibility') as HTMLButtonElement;
      if (tokenInput && btn) {
        if (tokenInput.type === 'password') {
          tokenInput.type = 'text';
          btn.textContent = '🔒 Hide';
        } else {
          tokenInput.type = 'password';
          btn.textContent = '👁️ Reveal';
        }
      }
    });

    container.querySelector('#btnClearConfig')?.addEventListener('click', () => {
      trustManager.updateBaoConfig({
        token: '',
        namespace: '',
        isConnected: false,
      });
      updateView();
    });

    container.querySelector('#btnGoToConfig')?.addEventListener('click', () => {
      activeTab = 'config';
      updateView();
    });

    container.querySelector('#btnGoToConfigFromSecrets')?.addEventListener('click', () => {
      activeTab = 'config';
      updateView();
    });

    container.querySelectorAll('.btn-toggle-mask').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = btn.closest('div');
        const span = row?.querySelector('.secret-mask-val') as HTMLElement;
        if (span) {
          const isMasked = span.getAttribute('data-masked') === 'true';
          const raw = span.getAttribute('data-secret-raw') || '';
          if (isMasked) {
            span.textContent = raw;
            span.setAttribute('data-masked', 'false');
            btn.textContent = '🔒 Hide';
          } else {
            span.textContent = '••••••••••••';
            span.setAttribute('data-masked', 'true');
            btn.textContent = '👁️ Reveal';
          }
        }
      });
    });

    container.querySelectorAll('[data-delete-secret]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-delete-secret')!;
        if (confirm(`Revoke and delete secret "${path}" from OpenBao?`)) {
          trustManager.deleteSecret(path);
        }
      });
    });

    container.querySelectorAll('[data-copy-cert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-copy-cert')!;
        navigator.clipboard.writeText(val);
        btn.textContent = '✓ Copied';
        setTimeout(() => (btn.textContent = '📋 Copy Fingerprint'), 1500);
      });
    });

    container.querySelectorAll('[data-copy-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-copy-key')!;
        navigator.clipboard.writeText(val);
        btn.textContent = '✓ Copied';
        setTimeout(() => (btn.textContent = '📋 Copy Public Key'), 1500);
      });
    });
  }

  trustManager.subscribe(updateView);
  updateView();

  return container;
}

// ==============================================================================
// Sovereign Substrate Configuration Wizard (mesh://wizard, mesh://setup)
// ==============================================================================

function renderConfigWizardView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'internal-view wizard-view';

  function updateView() {
    const state = configWizard.getState();
    const keys = trustManager.getKeys();
    const secrets = trustManager.getSecrets();

    const steps = [
      { id: 1, title: 'Identity & Keyring', icon: '🔑' },
      { id: 2, title: 'OpenBao & PKI', icon: '🔐' },
      { id: 3, title: 'Workspace & Git', icon: '⌨️' },
      { id: 4, title: 'Matrix Mesh', icon: '💬' },
      { id: 5, title: 'Runtime & Review', icon: '🚀' },
    ];

    container.innerHTML = `
      <div class="wizard-header">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px;">
          <div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="security-badge enterprise">SUBSTRATE WIZARD</span>
              <span style="font-size: 0.76rem; color: var(--fg-dim); font-family: var(--font-mono);">mesh://wizard</span>
            </div>
            <h1 class="wizard-title" style="margin: 6px 0 2px; font-size: 1.55rem; color: var(--fg-strong); font-weight: 800;">
              🧙 Substrate Configuration Wizard
            </h1>
            <p style="font-size: 0.84rem; color: var(--fg-muted); max-width: 680px; margin: 0; line-height: 1.45;">
              Interactive onboarding to configure the 5 sovereign substrate subsystems: Participant Keyring, OpenBao Secrets Vault & PKI, Sovereign Workspace & Git, Matrix Mesh Bridge, and MPM Runtime.
            </p>
          </div>
          <div style="display: flex; gap: 8px; align-items: center;">
            <button type="button" class="studio-action-btn" id="btnWizardResetAll" style="font-size: 0.74rem;">🔄 Reset Wizard</button>
            <button type="button" class="studio-action-btn" id="btnWizardCloseToPortal" style="font-size: 0.74rem;">✕ Exit to Home</button>
          </div>
        </div>

        <!-- Stepper Navigation Bar -->
        <div class="wizard-stepper">
          ${steps.map((s) => {
            const isActive = s.id === state.currentStep;
            const isPast = s.id < state.currentStep;
            return `
              <div class="wizard-step-pill ${isActive ? 'active' : ''} ${isPast ? 'completed' : ''}" data-nav-step="${s.id}">
                <div class="step-num">${isPast ? '✓' : s.id}</div>
                <div class="step-label">
                  <span class="step-icon">${s.icon}</span>
                  <span class="step-text">${s.title}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="wizard-body">
        ${renderWizardStepContent(state, keys, secrets)}
      </div>

      <div class="wizard-footer">
        <div style="display: flex; align-items: center; gap: 8px;">
          <button type="button" class="studio-action-btn" id="btnWizardPrev" ${state.currentStep === 1 ? 'disabled style="opacity: 0.4; cursor: not-allowed;"' : ''}>
            ◀ Previous
          </button>
          <span style="font-size: 0.78rem; color: var(--fg-dim); margin-left: 8px;">
            Step <strong>${state.currentStep}</strong> of 5
          </span>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          ${state.currentStep < 5 ? `
            <button type="button" class="studio-action-btn" id="btnWizardSkip" style="color: var(--fg-dim);">
              Skip Step ⏩
            </button>
            <button type="button" class="primary-btn" id="btnWizardNext">
              Next Step ➔
            </button>
          ` : `
            <button type="button" class="primary-btn wizard-finish-btn" id="btnWizardFinish">
              🚀 Apply Configuration & Complete Setup
            </button>
          `}
        </div>
      </div>
    `;

    attachWizardEventListeners(container);
  }

  function renderWizardStepContent(state: WizardDraftState, keys: CryptographicKey[], secrets: OpenBaoSecret[]): string {
    switch (state.currentStep) {
      case 1:
        return renderStep1Keyring(state, keys);
      case 2:
        return renderStep2OpenBao(state);
      case 3:
        return renderStep3Workspace(state, keys);
      case 4:
        return renderStep4Matrix(state, secrets);
      case 5:
        return renderStep5Review(state, keys);
      default:
        return '';
    }
  }

  function renderStep1Keyring(state: WizardDraftState, keys: CryptographicKey[]): string {
    const selectedKey = keys.find((k) => k.id === state.identity.selectedKeyId) || keys[0];

    return `
      <div class="wizard-step-pane">
        <div class="wizard-pane-header">
          <div class="wizard-pane-badge">STEP 1 OF 5</div>
          <h2 class="wizard-pane-title">🔑 Participant Identity & Cryptographic Keyring</h2>
          <p class="wizard-pane-desc">
            Define your operator identity and primary Ed25519 signing key. This key attests consent events to the HAL-fm Epistemic Ledger, signs Git commits, and verifies sovereign agent requests.
          </p>
        </div>

        <div class="wizard-grid-2col">
          <div class="wizard-card">
            <h3 class="wizard-card-title">Participant Identity</h3>
            <div class="studio-form-group">
              <label class="studio-label" for="wizParticipantName">Participant / Operator Name:</label>
              <input type="text" id="wizParticipantName" class="studio-input" value="${state.identity.participantName}" placeholder="e.g. Operator" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizParticipantRole">Participant Role / Title:</label>
              <input type="text" id="wizParticipantRole" class="studio-input" value="${state.identity.participantRole}" placeholder="e.g. Human Principal / Sovereign Operator" />
            </div>

            <div style="font-size: 0.76rem; color: var(--fg-dim); line-height: 1.45; margin-top: 8px;">
              💡 The operator name will automatically be synchronized with the Git author name and HAL-fm ledger participant ID.
            </div>
          </div>

          <div class="wizard-card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
              <h3 class="wizard-card-title" style="margin: 0;">Primary Signing Key (Ed25519)</h3>
              <button type="button" class="primary-btn" id="wizBtnGenerateKey" style="font-size: 0.75rem; padding: 4px 10px;">
                + Generate Key
              </button>
            </div>

            ${keys.length > 0 ? `
              <div class="studio-form-group">
                <label class="studio-label" for="wizKeySelect">Select Active Signing Key:</label>
                <select id="wizKeySelect" class="studio-input">
                  ${keys.map((k) => `
                    <option value="${k.id}" ${k.id === (selectedKey?.id || state.identity.selectedKeyId) ? 'selected' : ''}>
                      ${k.name} (${k.type}) - ${k.publicKey.slice(0, 16)}...
                    </option>
                  `).join('')}
                </select>
              </div>

              ${selectedKey ? `
                <div class="key-summary-card">
                  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <span style="font-weight: 700; color: var(--fg-strong); font-size: 0.82rem;">${selectedKey.name}</span>
                    <span class="security-badge secure">ACTIVE</span>
                  </div>
                  <div style="font-family: var(--font-mono); font-size: 0.72rem; color: var(--accent-cyan); word-break: break-all; background: rgba(0,0,0,0.3); padding: 6px 8px; border-radius: var(--radius-xs);">
                    ${selectedKey.publicKey}
                  </div>
                  <div style="display: flex; justify-content: space-between; font-size: 0.72rem; color: var(--fg-muted); margin-top: 6px;">
                    <span>Purpose: ${selectedKey.purpose}</span>
                    <span>Created: ${selectedKey.createdAt}</span>
                  </div>
                </div>
              ` : ''}
            ` : `
              <div class="wizard-empty-alert">
                <div style="font-size: 1.4rem; margin-bottom: 6px;">⚠️</div>
                <div style="font-weight: 600; color: var(--accent-amber); font-size: 0.84rem;">No Signing Keys Found</div>
                <p style="font-size: 0.78rem; color: var(--fg-muted); margin: 6px 0 12px;">
                  Your local keyring is empty. Click "+ Generate Key" to synthesize an Ed25519 root signing key for sovereign ledger attestation.
                </p>
                <button type="button" class="primary-btn" id="wizBtnGenerateKeyPrompt" style="font-size: 0.8rem; padding: 6px 14px;">
                  🔑 Generate Primary Key Now
                </button>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function renderStep2OpenBao(state: WizardDraftState): string {
    const { endpoint, namespace, token, testStatus } = state.openbao;

    return `
      <div class="wizard-step-pane">
        <div class="wizard-pane-header">
          <div class="wizard-pane-badge">STEP 2 OF 5</div>
          <h2 class="wizard-pane-title">🔐 OpenBao Secrets Vault & PKI Engine</h2>
          <p class="wizard-pane-desc">
            OpenBao (HashiCorp Vault open-source fork) stores confidential credentials, API keys, and dynamically issues leaf certificates for homelab private domains.
          </p>
        </div>

        <div class="wizard-grid-2col">
          <div class="wizard-card">
            <h3 class="wizard-card-title">Endpoint & Credentials</h3>
            <div class="studio-form-group">
              <label class="studio-label" for="wizBaoEndpoint">OpenBao Endpoint URL:</label>
              <input type="text" id="wizBaoEndpoint" class="studio-input" value="${endpoint}" placeholder="http://127.0.0.1:8200" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizBaoNamespace">Vault Namespace (optional):</label>
              <input type="text" id="wizBaoNamespace" class="studio-input" value="${namespace}" placeholder="Leave blank for root namespace" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizBaoToken">Client Authentication Token:</label>
              <div style="display: flex; gap: 6px;">
                <input type="password" id="wizBaoToken" class="studio-input" value="${token}" placeholder="s.xxxxxxxx or hvs.xxxxxxxx" style="font-family: var(--font-mono); flex: 1;" />
                <button type="button" class="studio-action-btn" id="wizBtnToggleBaoToken" style="font-size: 0.74rem; width: 75px;">👁️ Reveal</button>
              </div>
            </div>

            <div style="margin-top: 14px;">
              <button type="button" class="primary-btn" id="wizBtnTestBao" style="width: 100%; padding: 8px 12px; font-weight: 600;">
                🔌 Test Connection & Inspect Policies
              </button>
            </div>
          </div>

          <div class="wizard-card">
            <h3 class="wizard-card-title">Vault Status & Policy Inspection</h3>

            ${testStatus.tested ? `
              <div class="wizard-status-card ${testStatus.ok ? 'success' : 'failure'}">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                  <span class="security-badge ${testStatus.ok ? 'secure' : 'insecure'}">${testStatus.ok ? 'CONNECTED' : 'FAILED'}</span>
                  <span style="font-weight: 700; font-size: 0.82rem; color: var(--fg-strong);">${testStatus.message}</span>
                </div>

                ${testStatus.policies && testStatus.policies.length > 0 ? `
                  <div style="margin-top: 8px;">
                    <span style="font-size: 0.74rem; color: var(--fg-dim);">Discovered ACL Policies:</span>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px;">
                      ${testStatus.policies.map((p) => `<span class="sec-pill">${p}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}

                ${testStatus.kvScopes && testStatus.kvScopes.length > 0 ? `
                  <div style="margin-top: 8px;">
                    <span style="font-size: 0.74rem; color: var(--fg-dim);">Accessible KV Mounts:</span>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px;">
                      ${testStatus.kvScopes.map((s) => `<span class="sec-pill kv">${s}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            ` : `
              <div class="wizard-info-box">
                <div style="font-weight: 600; color: var(--fg-strong); font-size: 0.82rem; margin-bottom: 6px;">
                  💡 Local OpenBao / Vault Dev Server
                </div>
                <p style="font-size: 0.78rem; color: var(--fg-muted); margin: 0 0 8px; line-height: 1.45;">
                  To run a sovereign local dev vault in your terminal:
                </p>
                <pre style="background: #090c10; border: 1px solid var(--line-subtle); padding: 8px 10px; border-radius: var(--radius-xs); font-family: var(--font-mono); font-size: 0.74rem; color: var(--accent-cyan); margin: 0 0 8px;">openbao server -dev
# or: vault server -dev</pre>
                <p style="font-size: 0.74rem; color: var(--fg-dim); margin: 0;">
                  Copy the <code>Root Token</code> from terminal output, paste into the field, and click "Test Connection".
                </p>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function renderStep3Workspace(state: WizardDraftState, keys: CryptographicKey[]): string {
    const { workspaceRoot, gitAuthorName, gitAuthorEmail, remoteUrl, defaultBranch, openBaoTokenPath } = state.workspace;
    const signingKey = keys.find((k) => k.id === (state.workspace.signingKeyId || state.identity.selectedKeyId));

    return `
      <div class="wizard-step-pane">
        <div class="wizard-pane-header">
          <div class="wizard-pane-badge">STEP 3 OF 5</div>
          <h2 class="wizard-pane-title">⌨️ Sovereign Workspace & Git Repository</h2>
          <p class="wizard-pane-desc">
            Configure your local filesystem workspace and Git remote repository (Forgejo, GitHub, Gitea) to enable modal Neovim editing, sovereign branching, and cryptographically signed commits.
          </p>
        </div>

        <div class="wizard-grid-2col">
          <div class="wizard-card">
            <h3 class="wizard-card-title">Git Author & Remote Sync</h3>
            <div class="studio-form-group">
              <label class="studio-label" for="wizGitAuthorName">Git Author Name:</label>
              <input type="text" id="wizGitAuthorName" class="studio-input" value="${gitAuthorName}" placeholder="e.g. Operator" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizGitAuthorEmail">Git Author Email:</label>
              <input type="email" id="wizGitAuthorEmail" class="studio-input" value="${gitAuthorEmail}" placeholder="e.g. operator@example.com" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizGitRemoteUrl">Git Remote URL (Forgejo / GitHub):</label>
              <input type="text" id="wizGitRemoteUrl" class="studio-input" value="${remoteUrl}" placeholder="https://git.example.com/org/control-console-config.git" />
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div class="studio-form-group">
                <label class="studio-label" for="wizGitBranch">Default Branch:</label>
                <input type="text" id="wizGitBranch" class="studio-input" value="${defaultBranch}" placeholder="main" />
              </div>
              <div class="studio-form-group">
                <label class="studio-label" for="wizWorkspaceRoot">Host Workspace Root:</label>
                <input type="text" id="wizWorkspaceRoot" class="studio-input" value="${workspaceRoot}" placeholder="." />
              </div>
            </div>
          </div>

          <div class="wizard-card">
            <h3 class="wizard-card-title">Cryptographic Attestation & Secrets</h3>

            <div class="studio-form-group">
              <label class="studio-label" for="wizGitSecretPath">OpenBao Path for Git Auth Token:</label>
              <input type="text" id="wizGitSecretPath" class="studio-input" value="${openBaoTokenPath}" placeholder="secret/data/mesh/git" />
              <span style="font-size: 0.72rem; color: var(--fg-dim); margin-top: 3px; display: block;">
                Code Studio retrieves personal access tokens (PAT) securely from this OpenBao path.
              </span>
            </div>

            <div style="margin-top: 14px;">
              <label class="studio-label">Linked Ed25519 Signing Key:</label>
              ${signingKey ? `
                <div class="key-summary-card" style="margin-top: 4px;">
                  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-weight: 700; color: var(--accent-emerald); font-size: 0.82rem;">✓ ${signingKey.name}</span>
                    <span class="security-badge secure">SIGNING ACTIVE</span>
                  </div>
                  <div style="font-family: var(--font-mono); font-size: 0.72rem; color: var(--fg-muted); word-break: break-all;">
                    ${signingKey.publicKey}
                  </div>
                </div>
              ` : `
                <div style="padding: 10px; background: rgba(248, 81, 73, 0.1); border-radius: var(--radius-xs); border: 1px solid var(--accent-rose); font-size: 0.78rem; color: var(--accent-rose);">
                  ⚠️ No signing key selected. Return to Step 1 to generate a primary Ed25519 key.
                </div>
              `}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderStep4Matrix(state: WizardDraftState, secrets: OpenBaoSecret[]): string {
    const { homeserverUrl, userId, accessToken, roomId, testStatus } = state.matrix;
    const hasVaultMatrixSecret = secrets.some((s) => s.path.toLowerCase().includes('matrix'));

    return `
      <div class="wizard-step-pane">
        <div class="wizard-pane-header">
          <div class="wizard-pane-badge">STEP 4 OF 5</div>
          <h2 class="wizard-pane-title">💬 Matrix Mesh Bridge & Agent Coordination</h2>
          <p class="wizard-pane-desc">
            Connect to decentralized Matrix homeservers (Synapse, Conduit, Dendrite) for live agent swarm communication, notifications, and sovereign message audit trails.
          </p>
        </div>

        <div class="wizard-grid-2col">
          <div class="wizard-card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
              <h3 class="wizard-card-title" style="margin: 0;">Matrix Homeserver Endpoint</h3>
              ${hasVaultMatrixSecret ? `
                <button type="button" class="studio-action-btn" id="wizBtnAutoFillMatrix" style="font-size: 0.74rem; padding: 4px 10px;">
                  🔑 Auto-Fill from Vault
                </button>
              ` : ''}
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizMatrixHomeserver">Homeserver URL:</label>
              <input type="text" id="wizMatrixHomeserver" class="studio-input" value="${homeserverUrl}" placeholder="https://matrix.org" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizMatrixUserId">User MXID:</label>
              <input type="text" id="wizMatrixUserId" class="studio-input" value="${userId}" placeholder="@operator:matrix.org" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizMatrixToken">Matrix Access Token:</label>
              <div style="display: flex; gap: 6px;">
                <input type="password" id="wizMatrixToken" class="studio-input" value="${accessToken}" placeholder="syt_xxxxxxxxxxxx" style="font-family: var(--font-mono); flex: 1;" />
                <button type="button" class="studio-action-btn" id="wizBtnToggleMatrixToken" style="font-size: 0.74rem; width: 75px;">👁️ Reveal</button>
              </div>
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizMatrixRoomId">Target Mesh Room ID / Alias:</label>
              <input type="text" id="wizMatrixRoomId" class="studio-input" value="${roomId}" placeholder="e.g. !your-room-id:server.org or #room:server.org" />
            </div>

            <div style="margin-top: 14px;">
              <button type="button" class="primary-btn" id="wizBtnTestMatrix" style="width: 100%; padding: 8px 12px; font-weight: 600;">
                🔌 Test Homeserver Connectivity
              </button>
            </div>
          </div>

          <div class="wizard-card">
            <h3 class="wizard-card-title">Bridge Status & Verification</h3>

            ${testStatus.tested ? `
              <div class="wizard-status-card ${testStatus.ok ? 'success' : 'failure'}">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                  <span class="security-badge ${testStatus.ok ? 'secure' : 'insecure'}">${testStatus.ok ? 'VERIFIED' : 'UNREACHABLE'}</span>
                  <span style="font-weight: 700; font-size: 0.82rem; color: var(--fg-strong);">${testStatus.message}</span>
                </div>

                ${testStatus.versions && testStatus.versions.length > 0 ? `
                  <div style="margin-top: 8px;">
                    <span style="font-size: 0.74rem; color: var(--fg-dim);">Supported Matrix Versions:</span>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px;">
                      ${testStatus.versions.map((v) => `<span class="sec-pill">${v}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            ` : `
              <div class="wizard-info-box">
                <div style="font-weight: 600; color: var(--fg-strong); font-size: 0.82rem; margin-bottom: 6px;">
                  📡 Zero Mock Data Verification
                </div>
                <p style="font-size: 0.78rem; color: var(--fg-muted); margin: 0 0 8px; line-height: 1.45;">
                  Clicking "Test Homeserver Connectivity" triggers a real live HTTP GET request to <code>/_matrix/client/versions</code> on your specified homeserver.
                </p>
                <p style="font-size: 0.74rem; color: var(--fg-dim); margin: 0;">
                  Works seamlessly with public Matrix.org, Conduit, Dendrite, or homelab Synapse servers.
                </p>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function renderStep5Review(state: WizardDraftState, keys: CryptographicKey[]): string {
    const { registryCdn, testPackage, installedTestPackage, installStatusMessage } = state.runtime;
    const selectedKey = keys.find((k) => k.id === (state.workspace.signingKeyId || state.identity.selectedKeyId));

    const check1 = !!(state.identity.participantName && selectedKey);
    const check2 = !!state.openbao.endpoint;
    const check3 = !!(state.workspace.gitAuthorName && state.workspace.remoteUrl);
    const check4 = !!state.matrix.homeserverUrl;
    const check5 = !!registryCdn;

    const allReady = check1 && check2 && check3 && check4 && check5;

    return `
      <div class="wizard-step-pane">
        <div class="wizard-pane-header">
          <div class="wizard-pane-badge">STEP 5 OF 5</div>
          <h2 class="wizard-pane-title">🚀 Substrate Runtime, Package Registry & Final Review</h2>
          <p class="wizard-pane-desc">
            Verify the in-browser package manager (mpm) registry and review readiness across all 5 substrate subsystems before finalizing setup.
          </p>
        </div>

        <div class="wizard-grid-2col" style="margin-bottom: 18px;">
          <div class="wizard-card">
            <h3 class="wizard-card-title">Package Registry (mpm) & ESM Loader</h3>
            <div class="studio-form-group">
              <label class="studio-label" for="wizRegistryCdn">ESM Registry CDN URL:</label>
              <input type="text" id="wizRegistryCdn" class="studio-input" value="${registryCdn}" placeholder="https://esm.sh/" />
            </div>

            <div class="studio-form-group">
              <label class="studio-label" for="wizTestPackage">Test Package to Load:</label>
              <div style="display: flex; gap: 6px;">
                <input type="text" id="wizTestPackage" class="studio-input" value="${testPackage}" placeholder="dayjs" style="flex: 1;" />
                <button type="button" class="primary-btn" id="wizBtnTestInstall" style="font-size: 0.74rem; padding: 4px 12px; white-space: nowrap;">
                  📦 Test Install
                </button>
              </div>
            </div>

            <div style="margin-top: 10px; font-size: 0.78rem; color: ${installedTestPackage ? 'var(--accent-emerald)' : 'var(--fg-dim)'}; font-family: var(--font-mono);">
              ${installStatusMessage}
            </div>
          </div>

          <div class="wizard-card">
            <h3 class="wizard-card-title">Setup Summary & Attestation</h3>
            <div style="font-size: 0.8rem; color: var(--fg-muted); line-height: 1.5;">
              Applying configuration will:
              <ul style="margin: 6px 0 10px 18px; padding: 0;">
                <li>Commit all 5 subsystem configurations to local persistence</li>
                <li>Link your primary Ed25519 signing key to Code Studio & Ledger</li>
                <li>Emit a CloudEvents v1.0 event (<code>org.halfm.wizard.completed</code>)</li>
                <li>Activate your Sovereign Workspace & Dev Cockpit</li>
              </ul>
            </div>
          </div>
        </div>

        <!-- Substrate Readiness Matrix -->
        <h3 class="wizard-card-title" style="margin-bottom: 10px;">Substrate Readiness Matrix</h3>
        <div class="readiness-matrix-grid">
          <div class="readiness-card ${check1 ? 'ready' : 'pending'}">
            <div class="readiness-header">
              <span class="readiness-icon">🔑</span>
              <span class="readiness-status">${check1 ? 'READY' : 'ACTION NEEDED'}</span>
            </div>
            <div class="readiness-title">Participant Keyring</div>
            <div class="readiness-detail">
              ${selectedKey ? `${selectedKey.name}` : 'No key selected'}
            </div>
            <div class="readiness-sub">Operator: ${state.identity.participantName || 'Anonymous'}</div>
          </div>

          <div class="readiness-card ${check2 ? 'ready' : 'pending'}">
            <div class="readiness-header">
              <span class="readiness-icon">🔐</span>
              <span class="readiness-status">${state.openbao.testStatus.ok ? 'CONNECTED' : check2 ? 'CONFIGURED' : 'ACTION NEEDED'}</span>
            </div>
            <div class="readiness-title">OpenBao Secrets Vault</div>
            <div class="readiness-detail">${state.openbao.endpoint}</div>
            <div class="readiness-sub">${state.openbao.token ? 'Auth Token Provided' : 'Token unconfigured'}</div>
          </div>

          <div class="readiness-card ${check3 ? 'ready' : 'pending'}">
            <div class="readiness-header">
              <span class="readiness-icon">⌨️</span>
              <span class="readiness-status">${check3 ? 'READY' : 'ACTION NEEDED'}</span>
            </div>
            <div class="readiness-title">Workspace & Git Engine</div>
            <div class="readiness-detail">${state.workspace.remoteUrl ? state.workspace.remoteUrl.split('/').slice(-2).join('/') : 'Remote unconfigured'}</div>
            <div class="readiness-sub">Author: ${state.workspace.gitAuthorName || 'Unset'}</div>
          </div>

          <div class="readiness-card ${check4 ? 'ready' : 'pending'}">
            <div class="readiness-header">
              <span class="readiness-icon">💬</span>
              <span class="readiness-status">${state.matrix.testStatus.ok ? 'VERIFIED' : check4 ? 'CONFIGURED' : 'ACTION NEEDED'}</span>
            </div>
            <div class="readiness-title">Matrix Mesh Bridge</div>
            <div class="readiness-detail">${state.matrix.homeserverUrl}</div>
            <div class="readiness-sub">User: ${state.matrix.userId || 'Unset'}</div>
          </div>

          <div class="readiness-card ${check5 ? 'ready' : 'pending'}">
            <div class="readiness-header">
              <span class="readiness-icon">📦</span>
              <span class="readiness-status">${installedTestPackage ? 'VERIFIED' : check5 ? 'READY' : 'ACTION NEEDED'}</span>
            </div>
            <div class="readiness-title">Runtime & MPM Registry</div>
            <div class="readiness-detail">${registryCdn}</div>
            <div class="readiness-sub">${installedTestPackage ? 'ESM dynamic loader verified' : 'Ready for modules'}</div>
          </div>
        </div>

        ${allReady ? `
          <div style="background: rgba(63, 185, 80, 0.12); border: 1px solid var(--accent-emerald); border-radius: var(--radius-sm); padding: 12px 18px; margin-top: 16px; display: flex; align-items: center; justify-content: space-between;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-size: 1.3rem;">✓</span>
              <div>
                <div style="font-weight: 700; color: var(--accent-emerald); font-size: 0.86rem;">All Subsystems Configured & Verified</div>
                <div style="font-size: 0.78rem; color: var(--fg-muted);">Click "Apply Configuration & Complete Setup" below to write settings and enter the workspace.</div>
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function attachWizardEventListeners(el: HTMLElement) {
    // Stepper pills
    el.querySelectorAll('[data-nav-step]').forEach((pill) => {
      pill.addEventListener('click', () => {
        const stepNum = parseInt(pill.getAttribute('data-nav-step')!, 10) as WizardStepId;
        configWizard.setStep(stepNum);
      });
    });

    // Header buttons
    el.querySelector('#btnWizardResetAll')?.addEventListener('click', () => {
      if (confirm('Reset all wizard draft inputs to defaults?')) {
        configWizard.resetWizard();
      }
    });

    el.querySelector('#btnWizardCloseToPortal')?.addEventListener('click', () => {
      tabManager.navigateActiveTab('mesh://home');
    });

    // Footer buttons
    el.querySelector('#btnWizardPrev')?.addEventListener('click', () => {
      configWizard.prevStep();
    });

    el.querySelector('#btnWizardNext')?.addEventListener('click', () => {
      configWizard.nextStep();
    });

    el.querySelector('#btnWizardSkip')?.addEventListener('click', () => {
      configWizard.nextStep();
    });

    el.querySelector('#btnWizardFinish')?.addEventListener('click', () => {
      configWizard.applyAndComplete();
      alert('🎉 Substrate Configuration completed! HAL-fm Epistemic Ledger event stamped and settings applied.');
      tabManager.navigateActiveTab('mesh://home');
    });

    // Step 1 events
    const nameInput = el.querySelector('#wizParticipantName') as HTMLInputElement;
    nameInput?.addEventListener('input', () => {
      configWizard.updateIdentity({ participantName: nameInput.value.trim() });
    });

    const roleInput = el.querySelector('#wizParticipantRole') as HTMLInputElement;
    roleInput?.addEventListener('input', () => {
      configWizard.updateIdentity({ participantRole: roleInput.value.trim() });
    });

    const keySelect = el.querySelector('#wizKeySelect') as HTMLSelectElement;
    keySelect?.addEventListener('change', () => {
      configWizard.updateIdentity({ selectedKeyId: keySelect.value });
      configWizard.updateWorkspace({ signingKeyId: keySelect.value });
    });

    const handleGenKey = () => {
      const newKey = configWizard.generateSigningKey();
      alert(`Generated new Ed25519 signing key:\n${newKey.name}\nPublic Key: ${newKey.publicKey}`);
    };

    el.querySelector('#wizBtnGenerateKey')?.addEventListener('click', handleGenKey);
    el.querySelector('#wizBtnGenerateKeyPrompt')?.addEventListener('click', handleGenKey);

    // Step 2 events
    const baoEndpoint = el.querySelector('#wizBaoEndpoint') as HTMLInputElement;
    baoEndpoint?.addEventListener('change', () => {
      configWizard.updateOpenBao({ endpoint: baoEndpoint.value.trim() });
    });

    const baoNamespace = el.querySelector('#wizBaoNamespace') as HTMLInputElement;
    baoNamespace?.addEventListener('change', () => {
      configWizard.updateOpenBao({ namespace: baoNamespace.value.trim() });
    });

    const baoToken = el.querySelector('#wizBaoToken') as HTMLInputElement;
    baoToken?.addEventListener('change', () => {
      configWizard.updateOpenBao({ token: baoToken.value.trim() });
    });

    el.querySelector('#wizBtnToggleBaoToken')?.addEventListener('click', () => {
      const input = el.querySelector('#wizBaoToken') as HTMLInputElement;
      const btn = el.querySelector('#wizBtnToggleBaoToken') as HTMLButtonElement;
      if (input && btn) {
        if (input.type === 'password') {
          input.type = 'text';
          btn.textContent = '🔒 Hide';
        } else {
          input.type = 'password';
          btn.textContent = '👁️ Reveal';
        }
      }
    });

    el.querySelector('#wizBtnTestBao')?.addEventListener('click', async () => {
      const btn = el.querySelector('#wizBtnTestBao') as HTMLButtonElement;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Inspecting OpenBao...';
      }
      await configWizard.testOpenBao();
    });

    // Step 3 events
    const authorName = el.querySelector('#wizGitAuthorName') as HTMLInputElement;
    authorName?.addEventListener('change', () => {
      configWizard.updateWorkspace({ gitAuthorName: authorName.value.trim() });
    });

    const authorEmail = el.querySelector('#wizGitAuthorEmail') as HTMLInputElement;
    authorEmail?.addEventListener('change', () => {
      configWizard.updateWorkspace({ gitAuthorEmail: authorEmail.value.trim() });
    });

    const remoteUrl = el.querySelector('#wizGitRemoteUrl') as HTMLInputElement;
    remoteUrl?.addEventListener('change', () => {
      configWizard.updateWorkspace({ remoteUrl: remoteUrl.value.trim() });
    });

    const branch = el.querySelector('#wizGitBranch') as HTMLInputElement;
    branch?.addEventListener('change', () => {
      configWizard.updateWorkspace({ defaultBranch: branch.value.trim() });
    });

    const rootPath = el.querySelector('#wizWorkspaceRoot') as HTMLInputElement;
    rootPath?.addEventListener('change', () => {
      configWizard.updateWorkspace({ workspaceRoot: rootPath.value.trim() });
    });

    const secretPath = el.querySelector('#wizGitSecretPath') as HTMLInputElement;
    secretPath?.addEventListener('change', () => {
      configWizard.updateWorkspace({ openBaoTokenPath: secretPath.value.trim() });
    });

    // Step 4 events
    const homeserver = el.querySelector('#wizMatrixHomeserver') as HTMLInputElement;
    homeserver?.addEventListener('change', () => {
      configWizard.updateMatrix({ homeserverUrl: homeserver.value.trim() });
    });

    const userId = el.querySelector('#wizMatrixUserId') as HTMLInputElement;
    userId?.addEventListener('change', () => {
      configWizard.updateMatrix({ userId: userId.value.trim() });
    });

    const matrixToken = el.querySelector('#wizMatrixToken') as HTMLInputElement;
    matrixToken?.addEventListener('change', () => {
      configWizard.updateMatrix({ accessToken: matrixToken.value.trim() });
    });

    const roomId = el.querySelector('#wizMatrixRoomId') as HTMLInputElement;
    roomId?.addEventListener('change', () => {
      configWizard.updateMatrix({ roomId: roomId.value.trim() });
    });

    el.querySelector('#wizBtnToggleMatrixToken')?.addEventListener('click', () => {
      const input = el.querySelector('#wizMatrixToken') as HTMLInputElement;
      const btn = el.querySelector('#wizBtnToggleMatrixToken') as HTMLButtonElement;
      if (input && btn) {
        if (input.type === 'password') {
          input.type = 'text';
          btn.textContent = '🔒 Hide';
        } else {
          input.type = 'password';
          btn.textContent = '👁️ Reveal';
        }
      }
    });

    el.querySelector('#wizBtnAutoFillMatrix')?.addEventListener('click', () => {
      const ok = configWizard.autoFillMatrixTokenFromVault();
      if (ok) {
        alert('Auto-filled Matrix credentials from OpenBao secrets vault!');
      } else {
        alert('No Matrix secret found in OpenBao yet. You can enter them manually.');
      }
    });

    el.querySelector('#wizBtnTestMatrix')?.addEventListener('click', async () => {
      const btn = el.querySelector('#wizBtnTestMatrix') as HTMLButtonElement;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Testing Matrix...';
      }
      await configWizard.testMatrixConnection();
    });

    // Step 5 events
    const cdnInput = el.querySelector('#wizRegistryCdn') as HTMLInputElement;
    cdnInput?.addEventListener('change', () => {
      configWizard.updateRuntime({ registryCdn: cdnInput.value.trim() });
    });

    const pkgInput = el.querySelector('#wizTestPackage') as HTMLInputElement;
    pkgInput?.addEventListener('change', () => {
      configWizard.updateRuntime({ testPackage: pkgInput.value.trim() });
    });

    el.querySelector('#wizBtnTestInstall')?.addEventListener('click', async () => {
      const btn = el.querySelector('#wizBtnTestInstall') as HTMLButtonElement;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Installing...';
      }
      await configWizard.testInstallPackage();
    });
  }

  configWizard.subscribe(updateView);
  updateView();

  return container;
}

// ==============================================================================
// Drawer Management (Matrix, Ledger, WASM)
// ==============================================================================

function closeAllDrawers() {
  matrixDrawer.classList.remove('open');
  ledgerDrawer.classList.remove('open');
  wasmDrawer.classList.remove('open');
  cardStudioDrawer.classList.remove('open');
  btnToggleMatrix.classList.remove('active-glow');
  btnToggleLedger.classList.remove('active-glow');
  btnToggleWasm.classList.remove('active-glow');
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserShow();
  }
}

function openDrawer(drawer: HTMLElement, triggerBtn: HTMLButtonElement) {
  const activeTab = tabManager.getActiveTab();
  if (drawer === matrixDrawer && activeTab && activeTab.url === 'mesh://matrix') {
    // You cannot open the rightside panel popout modal when viewing the message in the center pane
    return;
  }
  const isOpen = drawer.classList.contains('open');
  closeAllDrawers();
  if (!isOpen) {
    if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
      nativeBrowserHide();
    }
    drawer.classList.add('open');
    triggerBtn.classList.add('active-glow');
  }
}

// ==============================================================================
// Matrix Chat Rendering & Interactions
// ==============================================================================

let activeThreadRootId: string | null = null;

function updateThreadBanner() {
  let banner = document.getElementById('chatThreadBanner');
  if (activeThreadRootId) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'chatThreadBanner';
      banner.style.display = 'flex';
      banner.style.alignItems = 'center';
      banner.style.justifyContent = 'space-between';
      banner.style.padding = '5px 10px';
      banner.style.fontSize = '0.72rem';
      banner.style.background = 'rgba(56, 189, 248, 0.15)';
      banner.style.borderTop = '1px solid rgba(56, 189, 248, 0.3)';
      banner.style.color = 'var(--accent-cyan)';
      chatForm.parentElement?.insertBefore(banner, chatForm);
    }
    banner.innerHTML = `
      <span>🧵 Replying in thread <code>${activeThreadRootId.slice(-8)}</code></span>
      <button type="button" id="btnCancelThread" style="background:transparent; border:none; color:var(--fg-dim); cursor:pointer; font-size:0.8rem;">✕</button>
    `;
    banner.querySelector('#btnCancelThread')?.addEventListener('click', () => {
      activeThreadRootId = null;
      updateThreadBanner();
    });
  } else if (banner) {
    banner.remove();
  }
}

function updateMatrixToolbarPill(): void {
  const pillText = document.getElementById('matrixComboPillText');
  if (pillText) {
    const activeChannel = matrixBridge.getActiveChannel();
    pillText.textContent = matrixBridge.getFriendlyChannelName(activeChannel.id);
  }
}

function promptRenameChannel(channelId: string): void {
  const current = matrixBridge.getFriendlyChannelName(channelId);
  const updated = window.prompt(`Set friendly display name for ${channelId}:`, current);
  if (updated && updated.trim()) {
    matrixBridge.setCustomFriendlyName(channelId, updated.trim());
    updateMatrixToolbarPill();
    renderMatrixTimeline(matrixBridge.getMessages());
    renderMatrixChannelDropdown();
    if (tabManager.getActiveTab()?.url === 'mesh://matrix') {
      tabManager.reloadActiveTab();
    }
  }
}

function renderMatrixTimeline(messages: MatrixMessage[]) {
  const activeChannel = matrixBridge.getActiveChannel();
  const drawerNameEl = document.getElementById('matrixDrawerChannelName');
  const drawerTypeEl = document.getElementById('matrixDrawerChannelType');
  const friendlyName = matrixBridge.getFriendlyChannelName(activeChannel.id);
  const cleanHandle = matrixBridge.getCleanHandle(activeChannel.id);
  const space = matrixBridge.getSpaceForChannel(activeChannel.id);

  updateMatrixToolbarPill();

  if (drawerNameEl) drawerNameEl.textContent = friendlyName;
  if (drawerTypeEl) {
    drawerTypeEl.innerHTML = activeChannel.isDm
      ? `Direct Message • <span class="matrix-handle-tag">${escapeHtml(cleanHandle)}</span>`
      : `${space ? escapeHtml(space.name) + ' • ' : ''}<span class="matrix-handle-tag">${escapeHtml(cleanHandle)}</span>`;
  }

  chatTimeline.innerHTML = '';

  const channelMessages = messages.filter((m) => !m.roomId || m.roomId === activeChannel.id);

  if (channelMessages.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '32px 16px';
    empty.style.textAlign = 'center';
    empty.style.color = 'var(--fg-dim)';
    empty.style.fontSize = '0.78rem';
    empty.innerHTML = `
      <div style="font-size: 2rem; margin-bottom: 8px;">${activeChannel.avatarEmoji || '💬'}</div>
      <div style="font-weight: 700; color: var(--fg-strong); margin-bottom: 4px;">${escapeHtml(friendlyName)}</div>
      <div style="margin-bottom: 6px;"><span class="matrix-handle-tag">${escapeHtml(cleanHandle)}</span></div>
      <p style="margin: 0; line-height: 1.4; color: var(--fg-muted);">${escapeHtml(activeChannel.topic || 'Powered by native matrix-rust-sdk with live timeline sync.')}</p>
    `;
    chatTimeline.appendChild(empty);
    return;
  }

  channelMessages.forEach((msg) => {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${msg.isBot ? 'bot' : 'user'}`;
    if (msg.is_thread_reply) {
      bubble.style.marginLeft = '16px';
      bubble.style.borderLeft = '2px solid var(--accent-cyan)';
    }

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.gap = '6px';

    const sender = document.createElement('span');
    sender.className = 'chat-sender';
    const authorName = msg.senderDisplayName || matrixBridge.resolveSenderDisplayName(msg.sender);
    const authorHandle = matrixBridge.getCleanHandle(msg.sender);
    sender.innerHTML = `<span style="font-weight:600; color:var(--fg-strong);">${escapeHtml(authorName)}</span> <span class="chat-sender-handle">${escapeHtml(authorHandle)}</span> <span style="font-size:0.68rem; color:var(--fg-dim); margin-left:6px;">${msg.formattedTime}</span>`;
    header.appendChild(sender);

    if (msg.is_thread_reply) {
      const threadBadge = document.createElement('span');
      threadBadge.style.fontSize = '0.64rem';
      threadBadge.style.padding = '1px 5px';
      threadBadge.style.borderRadius = '4px';
      threadBadge.style.background = 'rgba(56, 189, 248, 0.2)';
      threadBadge.style.color = 'var(--accent-cyan)';
      threadBadge.textContent = '🧵 Thread Reply';
      header.appendChild(threadBadge);
    }

    const content = document.createElement('div');
    content.className = 'chat-message-markdown';
    content.style.marginTop = '2px';
    content.innerHTML = renderMarkdown(msg.content);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.justifyContent = 'flex-end';
    actions.style.marginTop = '4px';

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.style.background = 'transparent';
    replyBtn.style.border = 'none';
    replyBtn.style.color = 'var(--fg-dim)';
    replyBtn.style.fontSize = '0.68rem';
    replyBtn.style.cursor = 'pointer';
    replyBtn.textContent = '💬 Reply in Thread';
    replyBtn.addEventListener('click', () => {
      activeThreadRootId = msg.thread_root_id || msg.id;
      updateThreadBanner();
      chatInput.focus();
    });
    actions.appendChild(replyBtn);

    bubble.appendChild(header);
    bubble.appendChild(content);
    bubble.appendChild(actions);
    chatTimeline.appendChild(bubble);
    attachMarkdownCopyHandlers(bubble);
  });

  chatTimeline.scrollTop = chatTimeline.scrollHeight;
}

// Matrix Toolbar Channel Dropdown
function renderMatrixChannelDropdown(): void {
  const menu = document.getElementById('matrixChannelDropdownMenu');
  if (!menu) return;

  const activeChannelId = matrixBridge.getActiveChannelId();
  const spaces = matrixBridge.getSpaces();
  const dms = matrixBridge.getDirectMessages();

  menu.innerHTML = `
    <div style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;">
      <!-- Spaces & Rooms Section -->
      <div class="matrix-dd-section">
        <div class="matrix-dd-section-title" style="display: flex; justify-content: space-between; align-items: center;">
          <span>🌐 Spaces & Channels</span>
          <button type="button" class="studio-action-btn" id="btnSyncMatrixDropdown" title="Sync live joined rooms from homeserver" style="width: 20px; height: 20px; font-size: 0.65rem; padding: 0;">🔄</button>
        </div>
        ${spaces.map((sp) => {
          const channels = matrixBridge.getChannelsForSpace(sp.id);
          return `
            <div style="margin-bottom: 4px;">
              <div style="font-size: 0.66rem; font-weight: 700; color: var(--fg-muted); padding: 2px 6px; text-transform: uppercase;">
                ${sp.icon} ${escapeHtml(sp.name)}
              </div>
              ${channels.length === 0 ? `
                <div style="font-size: 0.72rem; color: var(--fg-muted); padding: 4px 6px; font-style: italic;">
                  No joined rooms found. Click 🔄 to query your homeserver.
                </div>
              ` : channels.map((ch) => {
                const isSelected = ch.id === activeChannelId;
                const friendly = matrixBridge.getFriendlyChannelName(ch.id);
                const cleanHandle = matrixBridge.getCleanHandle(ch.id);
                return `
                  <div class="matrix-dd-item ${isSelected ? 'active' : ''}" data-dd-channel="${ch.id}">
                    <span style="font-size: 0.85rem;">${ch.avatarEmoji || '#'}</span>
                    <div class="matrix-dd-item-info">
                      <span class="matrix-dd-item-name">${escapeHtml(friendly)}</span>
                      <span class="matrix-handle-tag" style="margin-top:2px;">${escapeHtml(cleanHandle)}</span>
                    </div>
                    ${(ch.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${ch.unreadCount}</span>` : ''}
                    <button type="button" class="studio-action-btn" data-rename-channel="${ch.id}" title="Set friendly name" style="width:20px; height:20px; font-size:0.65rem; padding:0; margin-left:auto;">✏️</button>
                  </div>
                `;
              }).join('')}
            </div>
          `;
        }).join('')}
      </div>

      <!-- Direct Messages Section -->
      <div class="matrix-dd-section">
        <div class="matrix-dd-section-title">
          <span>💬 Direct Messages (DMs)</span>
        </div>
        ${dms.length === 0 ? `
          <div style="font-size: 0.72rem; color: var(--fg-muted); padding: 4px 6px; font-style: italic;">
            No direct messages yet.
          </div>
        ` : dms.map((dm) => {
          const isSelected = dm.id === activeChannelId;
          const friendly = matrixBridge.getFriendlyChannelName(dm.id);
          const cleanHandle = matrixBridge.getCleanHandle(dm.id);
          return `
            <div class="matrix-dd-item ${isSelected ? 'active' : ''}" data-dd-channel="${dm.id}">
              <div class="dm-avatar-wrapper" style="width: 20px; height: 20px; font-size: 0.75rem;">
                <span>${dm.avatarEmoji || '👤'}</span>
                <span class="dm-status-dot" style="width: 5px; height: 5px;"></span>
              </div>
              <div class="matrix-dd-item-info">
                <span class="matrix-dd-item-name">${escapeHtml(friendly)}</span>
                <span class="matrix-handle-tag" style="margin-top:2px;">${escapeHtml(cleanHandle)}</span>
              </div>
              ${(dm.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${dm.unreadCount}</span>` : ''}
              <button type="button" class="studio-action-btn" data-rename-channel="${dm.id}" title="Set friendly name" style="width:20px; height:20px; font-size:0.65rem; padding:0; margin-left:auto;">✏️</button>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <!-- Dropdown Footer -->
    <div class="matrix-dd-footer" style="display: flex; flex-direction: column; gap: 6px;">
      <button type="button" class="primary-btn" id="btnDdOpenMatrixCenter" style="padding: 6px 10px; font-size: 0.74rem; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;">
        <span>🖥️</span>
        <span>Open Full-Width Matrix Tab</span>
      </button>
      <button type="button" class="studio-action-btn" id="btnDdOpenByoAgent" style="padding: 6px 10px; font-size: 0.74rem; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;">
        <span>🤖</span>
        <span>BYO Agent &amp; Needle 3 Settings</span>
      </button>
    </div>
  `;

  menu.querySelector('#btnSyncMatrixDropdown')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const btn = menu.querySelector('#btnSyncMatrixDropdown') as HTMLButtonElement;
    if (btn) btn.textContent = '⏳';
    await matrixBridge.syncJoinedRooms();
    renderMatrixChannelDropdown();
  });

  menu.querySelectorAll('[data-dd-channel]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const channelId = el.getAttribute('data-dd-channel');
      if (channelId) {
        matrixBridge.setActiveChannelId(channelId);
        updateMatrixToolbarPill();
        closeMatrixChannelDropdown();
        const activeTab = tabManager.getActiveTab();
        if (activeTab && activeTab.url === 'mesh://matrix') {
          tabManager.reloadActiveTab();
        } else {
          openDrawer(matrixDrawer, btnToggleMatrix);
        }
      }
    });
  });

  menu.querySelectorAll('[data-rename-channel]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const chId = btn.getAttribute('data-rename-channel');
      if (chId) promptRenameChannel(chId);
    });
  });

  menu.querySelector('#btnDdOpenMatrixCenter')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMatrixChannelDropdown();
    tabManager.createTab('mesh://matrix', 'Matrix Workspace', true);
  });

  menu.querySelector('#btnDdOpenByoAgent')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMatrixChannelDropdown();
    openDrawer(matrixDrawer, btnToggleMatrix);
    btnMatrixTabAgent?.click();
  });
}

function toggleMatrixChannelDropdown(): void {
  const menu = document.getElementById('matrixChannelDropdownMenu');
  if (!menu) return;
  const isHidden = menu.style.display === 'none' || !menu.style.display;
  if (isHidden) {
    renderMatrixChannelDropdown();
    menu.style.display = 'flex';
  } else {
    menu.style.display = 'none';
  }
}

function closeMatrixChannelDropdown(): void {
  const menu = document.getElementById('matrixChannelDropdownMenu');
  if (menu) menu.style.display = 'none';
}

let matrixCenterActiveView: 'timeline' | 'agent-config' = 'timeline';

// Full-Width Center View (`mesh://matrix`)
function renderMatrixCenterView(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'matrix-center-shell';

  const activeChannel = matrixBridge.getActiveChannel();
  const friendlyActiveName = matrixBridge.getFriendlyChannelName(activeChannel.id);
  const cleanActiveHandle = matrixBridge.getCleanHandle(activeChannel.id);
  const activeSpace = matrixBridge.getSpaceForChannel(activeChannel.id);
  const spaces = matrixBridge.getSpaces();
  const dms = matrixBridge.getDirectMessages();
  const messages = matrixBridge.getMessages(activeChannel.id);
  const cfg = matrixBridge.getConfig();
  const agentCfg = byoAgentService.getConfig();
  const allChannels = matrixBridge.getAllChannels();

  updateMatrixToolbarPill();

  container.innerHTML = `
    <!-- Left Navigation Rail: Spaces, Rooms & DMs -->
    <aside class="matrix-center-sidebar">
      <div class="matrix-center-sidebar-header">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:1.1rem;">💬</span>
          <span style="font-weight:700; font-size:0.86rem; color:var(--fg-strong);">Matrix Workspace</span>
        </div>
        <span class="domfs-child-pill" style="font-size:0.65rem;">${cfg.isConnected ? '● Connected' : '○ Standby'}</span>
      </div>

      <div style="flex:1; overflow-y:auto; padding:8px; display:flex; flex-direction:column; gap:12px;">
        <!-- Spaces & Rooms -->
        <div class="matrix-dd-section">
          <div class="matrix-dd-section-title" style="display: flex; justify-content: space-between; align-items: center;">
            <span>🌐 Spaces & Rooms</span>
            <button type="button" class="studio-action-btn" id="btnCenterMatrixSync" title="Sync live joined rooms from homeserver" style="width: 20px; height: 20px; font-size: 0.65rem; padding: 0;">🔄</button>
          </div>
          ${spaces.map((sp) => {
            const channels = matrixBridge.getChannelsForSpace(sp.id);
            return `
              <div style="margin-bottom:6px;">
                <div style="font-size:0.68rem; font-weight:700; color:var(--fg-muted); padding:3px 6px; text-transform:uppercase; letter-spacing:0.04em;">
                  ${sp.icon} ${escapeHtml(sp.name)}
                </div>
                ${channels.length === 0 ? `
                  <div style="font-size: 0.72rem; color: var(--fg-muted); padding: 4px 6px; font-style: italic;">
                    No joined rooms found. Click 🔄 to query your homeserver.
                  </div>
                ` : channels.map((ch) => {
                  const friendly = matrixBridge.getFriendlyChannelName(ch.id);
                  const cleanHandle = matrixBridge.getCleanHandle(ch.id);
                  return `
                    <div class="matrix-dd-item ${ch.id === activeChannel.id && matrixCenterActiveView === 'timeline' ? 'active' : ''}" data-center-channel="${ch.id}">
                      <span style="font-size:0.85rem;">${ch.avatarEmoji || '#'}</span>
                      <div class="matrix-dd-item-info">
                        <span class="matrix-dd-item-name">${escapeHtml(friendly)}</span>
                        <span class="matrix-handle-tag" style="margin-top:2px;">${escapeHtml(cleanHandle)}</span>
                      </div>
                      ${(ch.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${ch.unreadCount}</span>` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            `;
          }).join('')}
        </div>

        <!-- Direct Messages -->
        <div class="matrix-dd-section">
          <div class="matrix-dd-section-title">
            <span>💬 Direct Messages (DMs)</span>
          </div>
          ${dms.length === 0 ? `
            <div style="font-size: 0.72rem; color: var(--fg-muted); padding: 4px 6px; font-style: italic;">
              No active direct messages.
            </div>
          ` : dms.map((dm) => {
            const friendly = matrixBridge.getFriendlyChannelName(dm.id);
            const cleanHandle = matrixBridge.getCleanHandle(dm.id);
            return `
              <div class="matrix-dd-item ${dm.id === activeChannel.id && matrixCenterActiveView === 'timeline' ? 'active' : ''}" data-center-channel="${dm.id}">
                <div class="dm-avatar-wrapper" style="width:22px; height:22px; font-size:0.75rem;">
                  <span>${dm.avatarEmoji || '👤'}</span>
                  <span class="dm-status-dot" style="width:5px; height:5px;"></span>
                </div>
                <div class="matrix-dd-item-info">
                  <span class="matrix-dd-item-name">${escapeHtml(friendly)}</span>
                  <span class="matrix-handle-tag" style="margin-top:2px;">${escapeHtml(cleanHandle)}</span>
                </div>
                ${(dm.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${dm.unreadCount}</span>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div style="padding:10px 14px; border-top:1px solid var(--line-subtle); background:#070a0f; display:flex; align-items:center; justify-content:space-between; font-size:0.72rem; color:var(--fg-dim);">
        <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:140px;">${escapeHtml(cfg.userId || 'Not signed in')}</span>
        <div style="display: flex; gap: 4px;">
          <button type="button" class="studio-action-btn ${matrixCenterActiveView === 'agent-config' ? 'active-glow' : ''}" id="btnCenterByoAgent" title="Bring Your Own Agent (BYOA) & Needle 3 Configuration" style="width:24px; height:24px; font-size:0.72rem;">🤖</button>
          <button type="button" class="studio-action-btn" id="btnCenterMatrixSettings" title="Homeserver Settings" style="width:24px; height:24px;">⚙️</button>
        </div>
      </div>
    </aside>

    <!-- Main Center Pane -->
    <main class="matrix-center-main">
      <header class="matrix-center-header">
        <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
          <span style="font-size:1.3rem;">${matrixCenterActiveView === 'agent-config' ? '🤖' : (activeChannel.avatarEmoji || '💬')}</span>
          <div style="display:flex; flex-direction:column; min-width:0;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-weight:700; font-size:0.95rem; color:var(--fg-strong); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${matrixCenterActiveView === 'agent-config' ? 'BYO Agent & WebLLM / RemoteGPU Configuration' : escapeHtml(friendlyActiveName)}
              </span>
              <span class="spaceship-chip mesh" style="font-size:0.65rem; padding:1px 6px;">
                ${matrixCenterActiveView === 'agent-config' ? 'ENGINE SETTINGS' : (activeChannel.isDm ? 'DIRECT MESSAGE' : 'ROOM')}
              </span>
              ${matrixCenterActiveView === 'timeline' ? `
                <button type="button" class="studio-action-btn" id="btnCenterRenameChannel" title="Set Custom Friendly Name" style="width:20px; height:20px; font-size:0.68rem; padding:0;">✏️</button>
              ` : ''}
            </div>
            <span style="font-size:0.72rem; color:var(--fg-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
              ${matrixCenterActiveView === 'agent-config'
                ? 'Pluggable Remote/Local inference with Cactus Labs Needle 3 live in-console action'
                : (activeSpace ? escapeHtml(activeSpace.name) + ' • ' : '') + '<span class="matrix-handle-tag">' + escapeHtml(cleanActiveHandle) + '</span>' + (activeChannel.topic ? ' • ' + escapeHtml(activeChannel.topic) : '')}
            </span>
          </div>
        </div>

        <div style="display:flex; align-items:center; gap:8px;">
          <button type="button" class="studio-action-btn ${matrixCenterActiveView === 'agent-config' ? 'active-glow' : ''}" id="btnCenterToggleAgentConfig" title="Toggle Agent Configuration" style="padding:4px 10px; font-size:0.74rem; width:auto; height:28px; gap:4px; display:inline-flex;">
            ${matrixCenterActiveView === 'agent-config' ? '💬 Back to Chat' : '🤖 Agent & WebLLM Config'}
          </button>
          <button type="button" class="studio-action-btn" id="btnPopoutToRightDrawer" title="Pop out into Right-Side Panel" style="padding:4px 8px; font-size:0.74rem; width:auto; height:28px; gap:4px; display:inline-flex;">⇥ Pop Out</button>
          ${matrixCenterActiveView === 'timeline' ? `
            <button type="button" class="studio-action-btn delete" id="btnCenterClearTimeline" title="Clear messages in channel" style="padding:4px 8px; font-size:0.74rem; width:auto; height:28px;">🧹 Clear</button>
          ` : ''}
        </div>
      </header>

      ${matrixCenterActiveView === 'agent-config' ? `
        <!-- Full-Width Agent & WebLLM / RemoteGPU Configuration Pane -->
        <div class="matrix-center-timeline" style="padding: 24px 32px; display: flex; flex-direction: column; gap: 20px; max-width: 900px; margin: 0 auto; width: 100%; overflow-y: auto;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--line-subtle); padding-bottom: 14px;">
            <div>
              <h2 style="font-size: 1.15rem; font-weight: 700; color: var(--fg-strong); margin: 0 0 4px 0; display: flex; align-items: center; gap: 8px;">
                <span>🤖 Bring Your Own Agent (BYOA) Architecture</span>
              </h2>
              <span style="font-size: 0.78rem; color: var(--fg-muted);">
                Support for <strong>Remote Device GPU</strong> (Ollama / vLLM / Homelab rig) or <strong>Local WebGPU</strong>. In-console integrations run live action via <strong>Cactus Labs Needle 3</strong>.
              </span>
            </div>
            <label style="display: flex; align-items: center; gap: 8px; font-size: 0.8rem; font-weight: 600; cursor: pointer; padding: 6px 14px; background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 6px;">
              <input type="checkbox" id="centerByoEnabled" ${agentCfg.enabled ? 'checked' : ''} />
              <span>In-Console Agent Active</span>
            </label>
          </div>

          <!-- Backend Switcher Cards -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
            <div class="trust-card ${agentCfg.backend === 'remote-gpu' ? 'active-border' : ''}" id="cardCenterBackendRemote" style="padding: 16px; cursor: pointer; border: 2px solid ${agentCfg.backend === 'remote-gpu' ? 'var(--accent-cyan)' : 'var(--line-subtle)'}; border-radius: var(--radius-sm); background: rgba(0,0,0,0.3); transition: border-color 0.2s;">
              <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                <span style="font-size: 1.3rem;">🖥️</span>
                <span style="font-weight: 700; font-size: 0.92rem; color: var(--fg-strong);">Remote Device GPU</span>
              </div>
              <p style="font-size: 0.76rem; color: var(--fg-muted); margin: 0; line-height: 1.45;">
                Connect to a dedicated GPU rig on your LAN/homelab (RTX 3090/4090, vLLM, Ollama, LMStudio) via OpenAI-compatible HTTP/SSE API.
              </p>
            </div>

            <div class="trust-card ${agentCfg.backend === 'local-webgpu' ? 'active-border' : ''}" id="cardCenterBackendWebGpu" style="padding: 16px; cursor: pointer; border: 2px solid ${agentCfg.backend === 'local-webgpu' ? 'var(--accent-cyan)' : 'var(--line-subtle)'}; border-radius: var(--radius-sm); background: rgba(0,0,0,0.3); transition: border-color 0.2s;">
              <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                <span style="font-size: 1.3rem;">⚡</span>
                <span style="font-weight: 700; font-size: 0.92rem; color: var(--fg-strong);">Local On-Device WebGPU</span>
              </div>
              <p style="font-size: 0.76rem; color: var(--fg-muted); margin: 0; line-height: 1.45;">
                Run zero-latency, sovereign on-device inference using <code>@mlc-ai/web-llm</code> shaders directly inside your Mesh client.
              </p>
            </div>
          </div>

          <!-- Remote GPU Connection Box -->
          <div id="centerSecRemoteGpu" style="display: ${agentCfg.backend === 'remote-gpu' ? 'flex' : 'none'}; flex-direction: column; gap: 12px; padding: 18px; background: rgba(0,0,0,0.25); border: 1px solid var(--line-subtle); border-radius: var(--radius-sm);">
            <div style="font-size: 0.86rem; font-weight: 700; color: var(--accent-cyan); display: flex; align-items: center; gap: 6px;">
              <span>🖥️ Remote GPU Connection Parameters (Homelab / Ollama / vLLM)</span>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
              <div class="studio-form-group">
                <label class="studio-label" for="centerRemoteBaseUrl">Host Endpoint URL</label>
                <input type="text" class="studio-input" id="centerRemoteBaseUrl" value="${escapeHtml(agentCfg.remoteBaseUrl)}" placeholder="http://192.168.1.100:11434/v1 or http://localhost:11434/v1" />
              </div>
              <div class="studio-form-group">
                <label class="studio-label" for="centerRemoteModel">Model Tag / Name</label>
                <input type="text" class="studio-input" id="centerRemoteModel" value="${escapeHtml(agentCfg.remoteModel)}" placeholder="e.g. qwen2.5-coder:7b, llama3.2, mistral" />
              </div>
            </div>
            <div class="studio-form-group">
              <label class="studio-label" for="centerRemoteApiKey">API Key (Optional / Bearer)</label>
              <input type="password" class="studio-input" id="centerRemoteApiKey" value="${escapeHtml(agentCfg.remoteApiKey)}" placeholder="Optional authorization bearer key (leave blank for local Ollama)" />
            </div>
            <div style="display: flex; gap: 12px; align-items: center;">
              <button type="button" class="primary-btn" id="btnCenterTestRemoteGpu" style="padding: 7px 16px; font-size: 0.78rem;">🔌 Test Remote GPU &amp; Query Models</button>
              <span id="centerRemoteStatusReadout" style="font-size: 0.75rem; color: var(--fg-dim);"></span>
            </div>
          </div>

          <!-- Local WebGPU Connection Box -->
          <div id="centerSecWebGpu" style="display: ${agentCfg.backend === 'local-webgpu' ? 'flex' : 'none'}; flex-direction: column; gap: 12px; padding: 18px; background: rgba(0,0,0,0.25); border: 1px solid var(--line-subtle); border-radius: var(--radius-sm);">
            <div style="font-size: 0.86rem; font-weight: 700; color: var(--accent-cyan); display: flex; align-items: center; gap: 6px;">
              <span>⚡ Local WebGPU Model Selection (@mlc-ai/web-llm)</span>
            </div>
            <div class="studio-form-group">
              <label class="studio-label" for="centerWebGpuModel">Selected Model Weights</label>
              <select class="studio-input" id="centerWebGpuModel" style="font-size: 0.82rem; padding: 8px;">
                <option value="Qwen2.5-0.5B-Instruct-q4f16_1-MLC" ${agentCfg.localModel === 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' ? 'selected' : ''}>Qwen2.5-0.5B-Instruct (350MB, Recommended for Code &amp; Reasoning)</option>
                <option value="SmolLM2-135M-Instruct-q0f16-MLC" ${agentCfg.localModel === 'SmolLM2-135M-Instruct-q0f16-MLC' ? 'selected' : ''}>SmolLM2-135M-Instruct (Ultra-fast, &lt;100MB download)</option>
                <option value="Llama-3.2-1B-Instruct-q4f16_1-MLC" ${agentCfg.localModel === 'Llama-3.2-1B-Instruct-q4f16_1-MLC' ? 'selected' : ''}>Llama-3.2-1B-Instruct (1B general assistant)</option>
              </select>
            </div>
            <div style="display: flex; gap: 12px; align-items: center;">
              <button type="button" class="primary-btn" id="btnCenterInitWebGpu" style="padding: 7px 16px; font-size: 0.78rem;">⚡ Download / Initialize WebGPU Shaders</button>
              <span id="centerWebGpuStatusReadout" style="font-size: 0.75rem; color: var(--fg-dim);"></span>
            </div>
          </div>

          <!-- Needle 3 Live In-Console Integrations (DOM-FS Live Script Tags) -->
          <div style="display: flex; flex-direction: column; gap: 12px; padding: 18px; background: rgba(0,0,0,0.25); border: 1px solid var(--line-subtle); border-radius: var(--radius-sm);">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div style="font-size: 0.86rem; font-weight: 700; color: var(--fg-strong); display: flex; align-items: center; gap: 6px;">
                <span>⚡ Cactus Labs Needle 3 Live In-Console Integrations</span>
              </div>
              <span class="spaceship-chip mesh" style="font-size: 0.68rem; padding: 2px 8px;">● Live Action Substrate</span>
            </div>
            <p style="font-size: 0.76rem; color: var(--fg-muted); margin: 0; line-height: 1.45;">
              Needle 3 uses grammar-constrained routing to detect user intent in chat messages. When tool execution is required, it can inject live executable <code>&lt;script&gt;</code> tags into the DOM, compile WAT WebAssembly, or execute terminal commands so that everything is <strong>live action</strong>!
            </p>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 4px;">
              <label style="display: flex; align-items: center; gap: 8px; font-size: 0.76rem; cursor: pointer;">
                <input type="checkbox" id="centerToolDomFs" ${agentCfg.tools.domFs ? 'checked' : ''} />
                <span>📁 <strong>DOM-FS Live &lt;script&gt; Tags &amp; Virtual DOM</strong></span>
              </label>
              <label style="display: flex; align-items: center; gap: 8px; font-size: 0.76rem; cursor: pointer;">
                <input type="checkbox" id="centerToolWasm" ${agentCfg.tools.wasm ? 'checked' : ''} />
                <span>⚙️ <strong>WebAssembly Compiler &amp; Runner (WAT)</strong></span>
              </label>
              <label style="display: flex; align-items: center; gap: 8px; font-size: 0.76rem; cursor: pointer;">
                <input type="checkbox" id="centerToolTerminal" ${agentCfg.tools.terminal ? 'checked' : ''} />
                <span>💻 <strong>Sovereign Terminal CLI Execution</strong></span>
              </label>
              <label style="display: flex; align-items: center; gap: 8px; font-size: 0.76rem; cursor: pointer;">
                <input type="checkbox" id="centerToolLedger" ${agentCfg.tools.ledger ? 'checked' : ''} />
                <span>📜 <strong>HAL-fm Provenance Ledger Attestation</strong></span>
              </label>
              <label style="display: flex; align-items: center; gap: 8px; font-size: 0.76rem; cursor: pointer;">
                <input type="checkbox" id="centerToolBrowser" ${agentCfg.tools.browser ? 'checked' : ''} />
                <span>🌐 <strong>Sovereign Browser Viewport Navigation</strong></span>
              </label>
            </div>
          </div>

          <!-- Room Association -->
          <div style="display: flex; flex-direction: column; gap: 12px; padding: 18px; background: rgba(0,0,0,0.25); border: 1px solid var(--line-subtle); border-radius: var(--radius-sm);">
            <div style="font-size: 0.86rem; font-weight: 700; color: var(--fg-strong);">Matrix Room &amp; Direct Message Associations</div>
            <div id="centerRoomsContainer" style="display: flex; flex-direction: column; gap: 4px; max-height: 140px; overflow-y: auto; padding: 8px; background: rgba(0,0,0,0.3); border: 1px solid var(--line-subtle); border-radius: var(--radius-xs);">
              <label style="font-size: 0.74rem; display: flex; align-items: center; gap: 6px; padding: 2px 4px; cursor: pointer; color: var(--accent-cyan);">
                <input type="checkbox" id="centerRoomAll" ${agentCfg.associatedRoomIds.length === 0 ? 'checked' : ''} />
                <span><strong>All Joined Rooms &amp; Direct Messages</strong></span>
              </label>
              <hr style="border: none; border-top: 1px solid var(--line-subtle); margin: 4px 0;" />
              ${allChannels.map((ch) => {
                const isChecked = agentCfg.associatedRoomIds.length === 0 || agentCfg.associatedRoomIds.includes(ch.id);
                const friendly = matrixBridge.getFriendlyChannelName(ch.id);
                const handle = matrixBridge.getCleanHandle(ch.id);
                return `
                  <label style="font-size: 0.74rem; display: flex; align-items: center; gap: 6px; padding: 3px 6px; cursor: pointer;">
                    <input type="checkbox" class="center-room-checkbox" value="${ch.id}" ${isChecked ? 'checked' : ''} />
                    <span>${ch.avatarEmoji || (ch.isDm ? '👤' : '#')}</span>
                    <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(friendly)}</span>
                    <span class="matrix-handle-tag" style="margin-left: auto;">${escapeHtml(handle)}</span>
                  </label>
                `;
              }).join('')}
            </div>
            <div style="display: flex; gap: 20px; align-items: center; margin-top: 4px;">
              <span style="font-size: 0.74rem; font-weight: 600; color: var(--fg-dim);">Trigger Policy:</span>
              <label style="font-size: 0.74rem; display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="centerTriggerMode" value="all" id="centerTriggerAll" ${agentCfg.triggerMode === 'all' ? 'checked' : ''} />
                <span>All messages in channel</span>
              </label>
              <label style="font-size: 0.74rem; display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="centerTriggerMode" value="mention" id="centerTriggerMention" ${agentCfg.triggerMode === 'mention' ? 'checked' : ''} />
                <span>Only when mentioned (@agent or !agent)</span>
              </label>
            </div>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 12px; margin-top: 6px; margin-bottom: 20px;">
            <button type="button" class="studio-action-btn" id="btnCenterReturnToChat" style="padding: 8px 18px; font-size: 0.8rem;">← Return to Chat</button>
            <button type="button" class="primary-btn" id="btnCenterSaveAgentConfig" style="padding: 8px 24px; font-size: 0.8rem; font-weight: 600;">💾 Save Agent Configuration</button>
          </div>
        </div>
      ` : `
        <!-- Center Timeline -->
        <div class="matrix-center-timeline" id="centerChatTimeline">
          ${messages.length === 0 ? `
            <div style="margin:auto; text-align:center; padding:40px; color:var(--fg-dim);">
              <div style="font-size:2.8rem; margin-bottom:12px;">${activeChannel.avatarEmoji || '💬'}</div>
              <h2 style="font-size:1.15rem; color:var(--fg-strong); margin-bottom:6px;">Welcome to ${escapeHtml(friendlyActiveName)}!</h2>
              <div style="margin-bottom:8px;"><span class="matrix-handle-tag">${escapeHtml(cleanActiveHandle)}</span></div>
              <p style="font-size:0.84rem; color:var(--fg-muted); max-width:440px; margin:0 auto; line-height:1.45;">${escapeHtml(activeChannel.topic || 'Send a message or dispatch an agent command to start chatting.')}</p>
            </div>
          ` : messages.map((m) => {
            const author = m.senderDisplayName || matrixBridge.resolveSenderDisplayName(m.sender);
            const authorHandle = matrixBridge.getCleanHandle(m.sender);
            return `
              <div class="matrix-center-bubble-card ${m.isBot ? 'agent' : 'user'}">
                <div class="matrix-card-avatar">
                  ${m.isBot ? '🤖' : '👤'}
                </div>
                <div class="matrix-card-content">
                  <div class="matrix-card-header">
                    <div style="display:flex; align-items:center; gap:6px;">
                      <span class="matrix-card-author" style="font-weight:600; color:var(--fg-strong);">${escapeHtml(author)}</span>
                      <span class="matrix-handle-tag" style="font-size:0.62rem;">${escapeHtml(authorHandle)}</span>
                    </div>
                    <span class="matrix-card-time">${m.formattedTime}</span>
                    ${m.is_thread_reply ? '<span style="font-size:0.64rem; padding:1px 6px; border-radius:4px; background:rgba(56, 189, 248, 0.2); color:var(--accent-cyan);">🧵 Thread</span>' : ''}
                    <button type="button" class="studio-action-btn btn-center-reply" data-reply-id="${m.thread_root_id || m.id}" style="margin-left:auto; width:auto; height:20px; padding:0 6px; font-size:0.68rem;" title="Reply in Thread">💬 Reply</button>
                  </div>
                  <div class="matrix-card-text chat-message-markdown">${renderMarkdown(m.content)}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Center Footer Composer -->
        <footer class="matrix-center-footer">
          <div id="centerThreadBanner" style="display:none; align-items:center; justify-content:space-between; padding:4px 8px; font-size:0.72rem; background:rgba(56,189,248,0.15); border-radius:4px; color:var(--accent-cyan);">
            <span id="centerThreadBannerText">🧵 Replying in thread</span>
            <button type="button" id="btnCancelCenterThread" style="background:transparent; border:none; color:var(--fg-dim); cursor:pointer;">✕</button>
          </div>
          <form id="centerChatForm" style="display:flex; gap:8px;">
            <input
              type="text"
              class="chat-input"
              id="centerChatInput"
              placeholder="Message ${escapeHtml(friendlyActiveName)} as ${escapeHtml(cfg.userId || '@operator')}..."
              autocomplete="off"
              style="padding:10px 14px; font-size:0.9rem;"
            />
            <button type="submit" class="primary-btn" style="padding:0 20px; font-size:0.86rem;">Send</button>
          </form>
        </footer>
      `}
    </main>
  `;

  // Wire events
  container.querySelectorAll('[data-center-channel]').forEach((el) => {
    el.addEventListener('click', () => {
      const chId = el.getAttribute('data-center-channel');
      if (chId) {
        matrixBridge.setActiveChannelId(chId);
        matrixCenterActiveView = 'timeline';
        updateMatrixToolbarPill();
        tabManager.reloadActiveTab();
      }
    });
  });

  container.querySelector('#btnCenterRenameChannel')?.addEventListener('click', () => {
    promptRenameChannel(activeChannel.id);
  });

  attachMarkdownCopyHandlers(container);

  // Toggle between Timeline and Agent Configuration Pane
  container.querySelector('#btnCenterToggleAgentConfig')?.addEventListener('click', () => {
    matrixCenterActiveView = matrixCenterActiveView === 'agent-config' ? 'timeline' : 'agent-config';
    tabManager.reloadActiveTab();
  });

  container.querySelector('#btnCenterByoAgent')?.addEventListener('click', () => {
    matrixCenterActiveView = 'agent-config';
    tabManager.reloadActiveTab();
  });

  container.querySelector('#btnCenterReturnToChat')?.addEventListener('click', () => {
    matrixCenterActiveView = 'timeline';
    tabManager.reloadActiveTab();
  });

  // Agent Config card toggles
  const cardRemote = container.querySelector('#cardCenterBackendRemote') as HTMLElement | null;
  const cardWebGpu = container.querySelector('#cardCenterBackendWebGpu') as HTMLElement | null;
  const secRemote = container.querySelector('#centerSecRemoteGpu') as HTMLElement;
  const secWebGpu = container.querySelector('#centerSecWebGpu') as HTMLElement;

  cardRemote?.addEventListener('click', () => {
    if (cardRemote) cardRemote.style.borderColor = 'var(--accent-cyan)';
    if (cardWebGpu) cardWebGpu.style.borderColor = 'var(--line-subtle)';
    if (secRemote) secRemote.style.display = 'flex';
    if (secWebGpu) secWebGpu.style.display = 'none';
  });

  cardWebGpu?.addEventListener('click', () => {
    if (cardWebGpu) cardWebGpu.style.borderColor = 'var(--accent-cyan)';
    if (cardRemote) cardRemote.style.borderColor = 'var(--line-subtle)';
    if (secRemote) secRemote.style.display = 'none';
    if (secWebGpu) secWebGpu.style.display = 'flex';
  });

  // Test Remote GPU button in Center Pane
  container.querySelector('#btnCenterTestRemoteGpu')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btnCenterTestRemoteGpu') as HTMLButtonElement;
    const readout = container.querySelector('#centerRemoteStatusReadout') as HTMLElement;
    const urlInput = container.querySelector('#centerRemoteBaseUrl') as HTMLInputElement;
    const modelInput = container.querySelector('#centerRemoteModel') as HTMLInputElement;
    const keyInput = container.querySelector('#centerRemoteApiKey') as HTMLInputElement;

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Testing Remote GPU...';
    }

    const res = await byoAgentService.testRemoteEndpoint(urlInput?.value.trim(), keyInput?.value.trim());

    if (readout) {
      readout.textContent = res.message;
      readout.style.color = res.ok ? 'var(--accent-emerald)' : 'var(--accent-rose)';
    }

    if (res.ok && res.models.length > 0 && modelInput && (!modelInput.value || !res.models.includes(modelInput.value))) {
      modelInput.value = res.models[0];
    }

    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔌 Test Remote GPU & Query Models';
    }
  });

  // Initialize WebGPU button in Center Pane
  container.querySelector('#btnCenterInitWebGpu')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btnCenterInitWebGpu') as HTMLButtonElement;
    const readout = container.querySelector('#centerWebGpuStatusReadout') as HTMLElement;
    const modelSelect = container.querySelector('#centerWebGpuModel') as HTMLSelectElement;

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Initializing WebGPU...';
    }

    try {
      const unbind = byoAgentService.subscribe(() => {
        if (readout) readout.textContent = byoAgentService.getMlcProgress();
      });
      await byoAgentService.initLocalWebGpu(modelSelect?.value);
      unbind();
      if (readout) {
        readout.textContent = '✓ WebGPU Model Ready for In-Console Inference!';
        readout.style.color = 'var(--accent-emerald)';
      }
    } catch (err: any) {
      if (readout) {
        readout.textContent = `WebGPU Error: ${err.message || String(err)}`;
        readout.style.color = 'var(--accent-rose)';
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ Download / Initialize WebGPU Shaders';
      }
    }
  });

  // Select all rooms checkbox in Center Pane
  const centerAllRooms = container.querySelector('#centerRoomAll') as HTMLInputElement;
  centerAllRooms?.addEventListener('change', () => {
    container.querySelectorAll('.center-room-checkbox').forEach((cb: any) => {
      cb.checked = centerAllRooms.checked;
    });
  });

  // Save Agent Configuration in Center Pane
  container.querySelector('#btnCenterSaveAgentConfig')?.addEventListener('click', () => {
    const enabledInput = container.querySelector('#centerByoEnabled') as HTMLInputElement;
    const isRemoteActive = (secRemote?.style.display !== 'none');
    const remoteUrl = (container.querySelector('#centerRemoteBaseUrl') as HTMLInputElement)?.value.trim();
    const remoteModel = (container.querySelector('#centerRemoteModel') as HTMLInputElement)?.value.trim();
    const remoteKey = (container.querySelector('#centerRemoteApiKey') as HTMLInputElement)?.value.trim();
    const localModel = (container.querySelector('#centerWebGpuModel') as HTMLSelectElement)?.value;
    const triggerMention = (container.querySelector('#centerTriggerMention') as HTMLInputElement)?.checked;

    const roomCheckboxes = container.querySelectorAll('.center-room-checkbox:checked') as NodeListOf<HTMLInputElement>;
    const allRoomsCheckbox = container.querySelector('#centerRoomAll') as HTMLInputElement;

    const selectedRooms: string[] = allRoomsCheckbox?.checked
      ? []
      : Array.from(roomCheckboxes).map((cb) => cb.value);

    byoAgentService.updateConfig({
      enabled: enabledInput ? enabledInput.checked : true,
      backend: isRemoteActive ? 'remote-gpu' : 'local-webgpu',
      remoteBaseUrl: remoteUrl || 'http://localhost:11434/v1',
      remoteModel: remoteModel || 'qwen2.5-coder:7b',
      remoteApiKey: remoteKey || '',
      localModel: localModel || 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
      triggerMode: triggerMention ? 'mention' : 'all',
      associatedRoomIds: selectedRooms,
      tools: {
        domFs: (container.querySelector('#centerToolDomFs') as HTMLInputElement)?.checked ?? true,
        wasm: (container.querySelector('#centerToolWasm') as HTMLInputElement)?.checked ?? true,
        terminal: (container.querySelector('#centerToolTerminal') as HTMLInputElement)?.checked ?? true,
        ledger: (container.querySelector('#centerToolLedger') as HTMLInputElement)?.checked ?? true,
        browser: (container.querySelector('#centerToolBrowser') as HTMLInputElement)?.checked ?? true,
      },
    });

    alert('✓ Bring Your Own Agent & Needle 3 configuration saved successfully.');
  });

  // Timeline & chat input handlers (active when in timeline view)
  const timeline = container.querySelector('#centerChatTimeline') as HTMLElement;
  if (timeline) timeline.scrollTop = timeline.scrollHeight;

  let centerThreadId: string | null = null;
  const threadBanner = container.querySelector('#centerThreadBanner') as HTMLElement;
  const threadBannerText = container.querySelector('#centerThreadBannerText') as HTMLElement;
  const btnCancelThread = container.querySelector('#btnCancelCenterThread');
  const chatInputEl = container.querySelector('#centerChatInput') as HTMLInputElement;

  btnCancelThread?.addEventListener('click', () => {
    centerThreadId = null;
    if (threadBanner) threadBanner.style.display = 'none';
  });

  container.querySelectorAll('.btn-center-reply').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repId = btn.getAttribute('data-reply-id');
      if (repId) {
        centerThreadId = repId;
        if (threadBanner) {
          threadBanner.style.display = 'flex';
          threadBannerText.textContent = `🧵 Replying in thread ${repId.slice(-8)}`;
        }
        chatInputEl?.focus();
      }
    });
  });

  const form = container.querySelector('#centerChatForm') as HTMLFormElement;
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInputEl?.value.trim();
    if (text) {
      matrixBridge.sendMessage(text, centerThreadId || undefined, activeChannel.id);
      chatInputEl.value = '';
      centerThreadId = null;
      if (threadBanner) threadBanner.style.display = 'none';
      tabManager.reloadActiveTab();
    }
  });

  container.querySelector('#btnPopoutToRightDrawer')?.addEventListener('click', () => {
    tabManager.navigateActiveTab('mesh://home');
    setTimeout(() => {
      openDrawer(matrixDrawer, btnToggleMatrix);
    }, 60);
  });

  container.querySelector('#btnCenterClearTimeline')?.addEventListener('click', () => {
    if (confirm(`Clear messages in ${activeChannel.name}?`)) {
      matrixBridge.clearMessages(activeChannel.id);
      tabManager.reloadActiveTab();
    }
  });

  container.querySelector('#btnCenterMatrixSettings')?.addEventListener('click', () => {
    tabManager.createTab('mesh://wizard', 'Configuration Wizard');
  });

  container.querySelector('#btnCenterMatrixSync')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btnCenterMatrixSync') as HTMLButtonElement;
    if (btn) btn.textContent = '⏳';
    await matrixBridge.syncJoinedRooms();
    tabManager.reloadActiveTab();
  });

  return container;
}

// Matrix Drawer Tab Toggles
const btnMatrixTabChat = document.getElementById('btnMatrixTabChat');
const btnMatrixTabConfig = document.getElementById('btnMatrixTabConfig');
const btnMatrixTabAgent = document.getElementById('btnMatrixTabAgent');
const matrixChatView = document.getElementById('matrixChatView');
const matrixConfigView = document.getElementById('matrixConfigView');
const matrixAgentView = document.getElementById('matrixAgentView');
const matrixDrawerFooter = document.getElementById('matrixDrawerFooter');
const matrixStatusReadout = document.getElementById('matrixStatusReadout');

const matrixCfgUrl = document.getElementById('matrixCfgUrl') as HTMLInputElement;
const matrixCfgUser = document.getElementById('matrixCfgUser') as HTMLInputElement;
const matrixCfgToken = document.getElementById('matrixCfgToken') as HTMLInputElement;
const matrixCfgRoom = document.getElementById('matrixCfgRoom') as HTMLInputElement;

function populateMatrixConfigInputs() {
  const cfg = matrixBridge.getConfig();
  if (matrixCfgUrl) matrixCfgUrl.value = cfg.homeserverUrl;
  if (matrixCfgUser) matrixCfgUser.value = cfg.userId;
  if (matrixCfgToken) matrixCfgToken.value = cfg.accessToken;
  if (matrixCfgRoom) matrixCfgRoom.value = cfg.roomId;
  if (matrixStatusReadout) matrixStatusReadout.textContent = matrixBridge.getLastTestStatus();
}

function populateByoAgentInputs() {
  const cfg = byoAgentService.getConfig();
  const enabledInput = document.getElementById('byoAgentEnabled') as HTMLInputElement;
  const remoteUrlInput = document.getElementById('byoRemoteBaseUrl') as HTMLInputElement;
  const remoteModelInput = document.getElementById('byoRemoteModel') as HTMLInputElement;
  const remoteKeyInput = document.getElementById('byoRemoteApiKey') as HTMLInputElement;
  const localModelSelect = document.getElementById('byoWebGpuModel') as HTMLSelectElement;

  const btnRemote = document.getElementById('btnBackendRemoteGpu');
  const btnWebGpu = document.getElementById('btnBackendWebGpu');
  const secRemote = document.getElementById('byoSectionRemoteGpu');
  const secWebGpu = document.getElementById('byoSectionWebGpu');

  if (enabledInput) enabledInput.checked = cfg.enabled;
  if (remoteUrlInput) remoteUrlInput.value = cfg.remoteBaseUrl;
  if (remoteModelInput) remoteModelInput.value = cfg.remoteModel;
  if (remoteKeyInput) remoteKeyInput.value = cfg.remoteApiKey;
  if (localModelSelect) localModelSelect.value = cfg.localModel;

  const setBackendUI = (backend: 'remote-gpu' | 'local-webgpu') => {
    if (backend === 'remote-gpu') {
      btnRemote?.classList.add('active');
      btnWebGpu?.classList.remove('active');
      if (secRemote) secRemote.style.display = 'flex';
      if (secWebGpu) secWebGpu.style.display = 'none';
    } else {
      btnWebGpu?.classList.add('active');
      btnRemote?.classList.remove('active');
      if (secRemote) secRemote.style.display = 'none';
      if (secWebGpu) secWebGpu.style.display = 'flex';
    }
  };

  setBackendUI(cfg.backend);

  if (btnRemote) btnRemote.onclick = () => setBackendUI('remote-gpu');
  if (btnWebGpu) btnWebGpu.onclick = () => setBackendUI('local-webgpu');

  // Trigger radio
  const triggerAll = document.getElementById('byoTriggerModeAll') as HTMLInputElement;
  const triggerMention = document.getElementById('byoTriggerModeMention') as HTMLInputElement;
  if (triggerAll && triggerMention) {
    if (cfg.triggerMode === 'mention') triggerMention.checked = true;
    else triggerAll.checked = true;
  }

  // Tool permissions
  const tDom = document.getElementById('toolPermDomFs') as HTMLInputElement;
  const tWasm = document.getElementById('toolPermWasm') as HTMLInputElement;
  const tTerm = document.getElementById('toolPermTerminal') as HTMLInputElement;
  const tLedg = document.getElementById('toolPermLedger') as HTMLInputElement;
  const tBrow = document.getElementById('toolPermBrowser') as HTMLInputElement;

  if (tDom) tDom.checked = cfg.tools.domFs;
  if (tWasm) tWasm.checked = cfg.tools.wasm;
  if (tTerm) tTerm.checked = cfg.tools.terminal;
  if (tLedg) tLedg.checked = cfg.tools.ledger;
  if (tBrow) tBrow.checked = cfg.tools.browser;

  // Populate joined rooms container
  const container = document.getElementById('byoAssociatedRoomsContainer');
  if (container) {
    const allChannels = matrixBridge.getAllChannels();
    if (allChannels.length === 0) {
      container.innerHTML = `
        <div style="font-size: 0.72rem; color: var(--fg-muted); padding: 4px; font-style: italic;">
          No joined rooms found. Connect to homeserver or click sync to discover your rooms.
        </div>
      `;
    } else {
      container.innerHTML = `
        <label style="font-size: 0.72rem; display: flex; align-items: center; gap: 6px; padding: 2px 4px; cursor: pointer; color: var(--accent-cyan);">
          <input type="checkbox" id="byoRoomAll" ${cfg.associatedRoomIds.length === 0 ? 'checked' : ''} />
          <span><strong>All Joined Rooms &amp; DMs</strong></span>
        </label>
        <hr style="border: none; border-top: 1px solid var(--line-subtle); margin: 2px 0;" />
        ${allChannels.map((ch) => {
          const isChecked = cfg.associatedRoomIds.length === 0 || cfg.associatedRoomIds.includes(ch.id);
          const friendly = matrixBridge.getFriendlyChannelName(ch.id);
          const handle = matrixBridge.getCleanHandle(ch.id);
          return `
            <label style="font-size: 0.72rem; display: flex; align-items: center; gap: 6px; padding: 2px 4px; cursor: pointer;">
              <input type="checkbox" class="byo-room-checkbox" value="${ch.id}" ${isChecked ? 'checked' : ''} />
              <span>${ch.avatarEmoji || (ch.isDm ? '👤' : '#')}</span>
              <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(friendly)}</span>
              <span class="matrix-handle-tag" style="margin-left: auto;">${escapeHtml(handle)}</span>
            </label>
          `;
        }).join('')}
      `;

      const allCheckbox = container.querySelector('#byoRoomAll') as HTMLInputElement;
      allCheckbox?.addEventListener('change', () => {
        container.querySelectorAll('.byo-room-checkbox').forEach((cb: any) => {
          cb.checked = allCheckbox.checked;
        });
      });
    }
  }
}

populateMatrixConfigInputs();

btnMatrixTabChat?.addEventListener('click', () => {
  btnMatrixTabChat.classList.add('active');
  btnMatrixTabConfig?.classList.remove('active');
  btnMatrixTabAgent?.classList.remove('active');
  if (matrixChatView) matrixChatView.style.display = 'flex';
  if (matrixConfigView) matrixConfigView.style.display = 'none';
  if (matrixAgentView) matrixAgentView.style.display = 'none';
  if (matrixDrawerFooter) matrixDrawerFooter.style.display = 'flex';
});

btnMatrixTabConfig?.addEventListener('click', () => {
  btnMatrixTabConfig.classList.add('active');
  btnMatrixTabChat?.classList.remove('active');
  btnMatrixTabAgent?.classList.remove('active');
  if (matrixChatView) matrixChatView.style.display = 'none';
  if (matrixConfigView) matrixConfigView.style.display = 'flex';
  if (matrixAgentView) matrixAgentView.style.display = 'none';
  if (matrixDrawerFooter) matrixDrawerFooter.style.display = 'none';
  populateMatrixConfigInputs();
});

btnMatrixTabAgent?.addEventListener('click', () => {
  btnMatrixTabAgent.classList.add('active');
  btnMatrixTabChat?.classList.remove('active');
  btnMatrixTabConfig?.classList.remove('active');
  if (matrixChatView) matrixChatView.style.display = 'none';
  if (matrixConfigView) matrixConfigView.style.display = 'none';
  if (matrixAgentView) matrixAgentView.style.display = 'flex';
  if (matrixDrawerFooter) matrixDrawerFooter.style.display = 'none';
  populateByoAgentInputs();
});

document.getElementById('btnTestRemoteGpu')?.addEventListener('click', async () => {
  const btn = document.getElementById('btnTestRemoteGpu') as HTMLButtonElement;
  const statusEl = document.getElementById('byoRemoteStatusReadout');
  const urlInput = document.getElementById('byoRemoteBaseUrl') as HTMLInputElement;
  const keyInput = document.getElementById('byoRemoteApiKey') as HTMLInputElement;
  const modelInput = document.getElementById('byoRemoteModel') as HTMLInputElement;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Testing Remote GPU...';
  }

  const res = await byoAgentService.testRemoteEndpoint(urlInput?.value.trim(), keyInput?.value.trim());

  if (statusEl) {
    statusEl.textContent = res.message;
    statusEl.style.color = res.ok ? 'var(--accent-emerald)' : 'var(--accent-rose)';
  }

  if (res.ok && res.models.length > 0 && modelInput && (!modelInput.value || !res.models.includes(modelInput.value))) {
    modelInput.value = res.models[0];
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = '🔌 Test Remote GPU & Query Models';
  }
});

document.getElementById('btnInitLocalWebGpu')?.addEventListener('click', async () => {
  const btn = document.getElementById('btnInitLocalWebGpu') as HTMLButtonElement;
  const statusEl = document.getElementById('byoWebGpuStatusReadout');
  const modelSelect = document.getElementById('byoWebGpuModel') as HTMLSelectElement;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Initializing WebGPU...';
  }

  try {
    const unbind = byoAgentService.subscribe(() => {
      if (statusEl) statusEl.textContent = byoAgentService.getMlcProgress();
    });
    await byoAgentService.initLocalWebGpu(modelSelect?.value);
    unbind();
    if (statusEl) {
      statusEl.textContent = '✓ WebGPU Model Ready for In-Console Inference!';
      statusEl.style.color = 'var(--accent-emerald)';
    }
  } catch (err: any) {
    if (statusEl) {
      statusEl.textContent = `WebGPU Error: ${err.message || String(err)}`;
      statusEl.style.color = 'var(--accent-rose)';
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '⚡ Download / Initialize WebGPU Shaders';
    }
  }
});

document.getElementById('btnSaveAgentConfig')?.addEventListener('click', () => {
  const enabledInput = document.getElementById('byoAgentEnabled') as HTMLInputElement;
  const isRemoteActive = document.getElementById('btnBackendRemoteGpu')?.classList.contains('active');
  const remoteUrl = (document.getElementById('byoRemoteBaseUrl') as HTMLInputElement)?.value.trim();
  const remoteModel = (document.getElementById('byoRemoteModel') as HTMLInputElement)?.value.trim();
  const remoteKey = (document.getElementById('byoRemoteApiKey') as HTMLInputElement)?.value.trim();
  const localModel = (document.getElementById('byoWebGpuModel') as HTMLSelectElement)?.value;
  const triggerMention = (document.getElementById('byoTriggerModeMention') as HTMLInputElement)?.checked;

  const roomCheckboxes = document.querySelectorAll('.byo-room-checkbox:checked') as NodeListOf<HTMLInputElement>;
  const allRoomsCheckbox = document.getElementById('byoRoomAll') as HTMLInputElement;

  const selectedRooms: string[] = allRoomsCheckbox?.checked
    ? []
    : Array.from(roomCheckboxes).map((cb) => cb.value);

  byoAgentService.updateConfig({
    enabled: enabledInput ? enabledInput.checked : true,
    backend: isRemoteActive ? 'remote-gpu' : 'local-webgpu',
    remoteBaseUrl: remoteUrl || 'http://localhost:11434/v1',
    remoteModel: remoteModel || 'qwen2.5-coder:7b',
    remoteApiKey: remoteKey || '',
    localModel: localModel || 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    triggerMode: triggerMention ? 'mention' : 'all',
    associatedRoomIds: selectedRooms,
    tools: {
      domFs: (document.getElementById('toolPermDomFs') as HTMLInputElement)?.checked ?? true,
      wasm: (document.getElementById('toolPermWasm') as HTMLInputElement)?.checked ?? true,
      terminal: (document.getElementById('toolPermTerminal') as HTMLInputElement)?.checked ?? true,
      ledger: (document.getElementById('toolPermLedger') as HTMLInputElement)?.checked ?? true,
      browser: (document.getElementById('toolPermBrowser') as HTMLInputElement)?.checked ?? true,
    },
  });

  alert('✓ Bring Your Own Agent & Needle 3 settings saved.');
});

document.getElementById('btnToggleMatrixToken')?.addEventListener('click', () => {
  if (matrixCfgToken) {
    matrixCfgToken.type = matrixCfgToken.type === 'password' ? 'text' : 'password';
  }
});

document.getElementById('btnSaveMatrixConfig')?.addEventListener('click', () => {
  matrixBridge.updateConfig({
    homeserverUrl: matrixCfgUrl?.value.trim() || 'https://matrix.org',
    userId: matrixCfgUser?.value.trim() || '',
    accessToken: matrixCfgToken?.value.trim() || '',
    roomId: matrixCfgRoom?.value.trim() || '',
  });
  alert('Matrix configuration parameters saved.');
});

document.getElementById('btnTestMatrixConn')?.addEventListener('click', async () => {
  const btn = document.getElementById('btnTestMatrixConn') as HTMLButtonElement;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Testing...';
  }

  matrixBridge.updateConfig({
    homeserverUrl: matrixCfgUrl?.value.trim() || 'https://matrix.org',
    userId: matrixCfgUser?.value.trim() || '',
    accessToken: matrixCfgToken?.value.trim() || '',
    roomId: matrixCfgRoom?.value.trim() || '',
  });

  const res = await matrixBridge.testConnection();
  if (matrixStatusReadout) {
    matrixStatusReadout.textContent = res.message;
    matrixStatusReadout.style.color = res.ok ? 'var(--accent-emerald)' : 'var(--accent-rose)';
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = '🔌 Test Homeserver Connection';
  }
});

document.getElementById('btnMatrixReadBao')?.addEventListener('click', () => {
  const secrets = trustManager.getSecrets();
  const matrixSecret = secrets.find((s) => s.path.includes('matrix'));
  if (matrixSecret) {
    const tokenVal = matrixSecret.data['token'] || matrixSecret.data['access_token'] || Object.values(matrixSecret.data)[0];
    if (tokenVal && matrixCfgToken) {
      matrixCfgToken.value = tokenVal;
      alert(`Auto-filled Matrix token from OpenBao secret path "${matrixSecret.path}".`);
      return;
    }
  }
  alert('No Matrix token found in OpenBao secrets vault. Add a secret with path "mesh/matrix/token" in the Trust Manager.');
});

document.getElementById('btnClearMatrixHistory')?.addEventListener('click', () => {
  const activeChannel = matrixBridge.getActiveChannel();
  if (confirm(`Clear message timeline for ${activeChannel.name}?`)) {
    matrixBridge.clearMessages(activeChannel.id);
  }
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text) {
    const activeChannel = matrixBridge.getActiveChannel();
    matrixBridge.sendMessage(text, activeThreadRootId || undefined, activeChannel.id);
    chatInput.value = '';
    activeThreadRootId = null;
    updateThreadBanner();
  }
});

// ==============================================================================
// Provenance Ledger Stream Rendering & Configuration
// ==============================================================================

const btnLedgerTabEvents = document.getElementById('btnLedgerTabEvents');
const btnLedgerTabConfig = document.getElementById('btnLedgerTabConfig');
const ledgerEventsView = document.getElementById('ledgerEventsView');
const ledgerConfigView = document.getElementById('ledgerConfigView');

btnLedgerTabEvents?.addEventListener('click', () => {
  btnLedgerTabEvents.classList.add('active');
  btnLedgerTabConfig?.classList.remove('active');
  if (ledgerEventsView) ledgerEventsView.style.display = 'flex';
  if (ledgerConfigView) ledgerConfigView.style.display = 'none';
});

btnLedgerTabConfig?.addEventListener('click', () => {
  btnLedgerTabConfig.classList.add('active');
  btnLedgerTabEvents?.classList.remove('active');
  if (ledgerEventsView) ledgerEventsView.style.display = 'none';
  if (ledgerConfigView) ledgerConfigView.style.display = 'flex';
});

document.getElementById('btnExportLedgerJson')?.addEventListener('click', () => {
  const events = ledger.getEvents();
  const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hal-fm-epistemic-ledger-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('btnClearLedgerEvents')?.addEventListener('click', () => {
  if (confirm('Clear all recorded epistemic events from the ledger?')) {
    ledger.clear();
  }
});

function renderLedgerEvents(events: LedgerEvent[]) {
  ledgerTimeline.innerHTML = '';

  if (events.length === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '32px 16px';
    empty.style.textAlign = 'center';
    empty.style.color = 'var(--fg-dim)';
    empty.style.fontSize = '0.78rem';
    empty.innerHTML = `
      <div style="font-size: 2rem; margin-bottom: 8px;">📜</div>
      <div style="font-weight: 700; color: var(--fg-strong); margin-bottom: 4px;">Ledger Empty</div>
      <p style="margin: 0; line-height: 1.4; color: var(--fg-muted);">All participant actions, consent records, and attestation events will stream here.</p>
    `;
    ledgerTimeline.appendChild(empty);
    return;
  }

  events.slice(0, 50).forEach((ev) => {
    const item = document.createElement('div');
    item.className = 'ledger-item';

    const row = document.createElement('div');
    row.className = 'ledger-meta-row';

    const typeEl = document.createElement('span');
    typeEl.className = 'ledger-type';
    typeEl.textContent = ev.type.replace('org.halfm.', '');

    const timeEl = document.createElement('span');
    timeEl.className = 'ledger-time';
    timeEl.textContent = new Date(ev.time).toLocaleTimeString();

    row.appendChild(typeEl);
    row.appendChild(timeEl);

    const resourceEl = document.createElement('div');
    resourceEl.className = 'ledger-resource';
    resourceEl.textContent = `${ev.data.action}: ${ev.data.resource}`;

    item.appendChild(row);
    item.appendChild(resourceEl);

    if (ev.data.contentDigest) {
      const digestEl = document.createElement('div');
      digestEl.className = 'ledger-digest';
      digestEl.textContent = ev.data.contentDigest.slice(0, 32) + '...';
      item.appendChild(digestEl);
    }

    ledgerTimeline.appendChild(item);
  });
}

// ==============================================================================
// WASM Runner Drawer Rendering
// ==============================================================================

function renderWasmShelf() {
  const modules = wasmHost.getAvailableModules();
  wasmModuleList.innerHTML = '';

  modules.forEach((mod) => {
    const card = document.createElement('div');
    card.className = 'mesh-card';

    card.innerHTML = `
      <div class="mesh-card-header">
        <span class="security-badge internal">${mod.category.toUpperCase()}</span>
        <span class="ledger-time">v${mod.version}</span>
      </div>
      <div class="mesh-card-title">${mod.name}</div>
      <div class="mesh-card-desc">${mod.description}</div>
      <div class="ledger-digest" style="margin-top:4px;">Digest: ${mod.digest.slice(0, 24)}...</div>
      <div style="margin-top:12px; display:flex; gap:8px;">
        <button class="primary-btn" id="btnRunWasm-${mod.id}">Execute WASM FNV-1a Hash</button>
      </div>
      <div id="wasmOutput-${mod.id}" style="margin-top:10px; font-family:var(--font-mono); font-size:0.8rem; color:var(--accent-emerald);"></div>
    `;

    wasmModuleList.appendChild(card);

    card.querySelector(`#btnRunWasm-${mod.id}`)?.addEventListener('click', async () => {
      const outputEl = card.querySelector(`#wasmOutput-${mod.id}`) as HTMLElement;
      outputEl.textContent = 'Executing WebAssembly binary...';
      try {
        const seed = Math.floor(Math.random() * 10000);
        const val = 42;
        const result = await wasmHost.execute(mod.id, 'hash32', seed, val);
        outputEl.innerHTML = `✓ Result: <strong>${result.output}</strong> (computed in ${result.durationMs}ms)<br/><span style="color:var(--fg-dim);font-size:0.7rem;">Logged to Epistemic Ledger</span>`;
      } catch (err: unknown) {
        outputEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
    });
  });
}

// ==============================================================================
// Event Wiring
// ==============================================================================

tabManager.subscribe(renderTabs);
matrixBridge.subscribe(renderMatrixTimeline);
ledger.subscribe(renderLedgerEvents);
renderWasmShelf();
updateMatrixToolbarPill();

// Sync active tab URL when child webview navigates internally (e.g. clicking links)
nativeBrowserOnNavigated((url: string) => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    activeTab.url = url;
    activeTab.displayUrl = url;
    omniboxInput.value = url;
    const urlSpan = document.querySelector('.external-web-url');
    if (urlSpan) urlSpan.textContent = url;
  }
});

// Omnibox Navigation & Wizard Button
omniboxForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (omniboxInput) {
    const input = omniboxInput.value;
    tabManager.navigateActiveTab(input);
  }
});

btnOmniboxWizard?.addEventListener('click', (e) => {
  e.preventDefault();
  tabManager.createTab('mesh://wizard', 'Substrate Configuration Wizard', true);
});

// Main Menu & Mega-Menu Wiring
btnMainMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMainMenu();
});

// Tabs Mega-Menu Wiring
btnTabsMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleTabsMenu();
});

// Prevent internal menu clicks from bubbling to window and closing the menus
mainMegaMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
});
tabsMegaMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
});

// Close mega menus on click outside
window.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (mainMegaMenu && (mainMegaMenu.classList.contains('open') || mainMegaMenu.style.display !== 'none')) {
    if (!mainMegaMenu.contains(target) && target !== btnMainMenu && !btnMainMenu?.contains(target)) {
      closeMainMenu();
    }
  }
  if (tabsMegaMenu && (tabsMegaMenu.classList.contains('open') || tabsMegaMenu.style.display !== 'none')) {
    if (!tabsMegaMenu.contains(target) && target !== btnTabsMenu && !btnTabsMenu?.contains(target)) {
      closeTabsMenu();
    }
  }
  if (matrixChannelDropdownMenu && matrixChannelDropdownMenu.style.display !== 'none') {
    if (!matrixChannelDropdownMenu.contains(target) && target !== btnMatrixChannelDropdown && !btnMatrixChannelDropdown?.contains(target)) {
      closeMatrixChannelDropdown();
    }
  }
});

// Escape key closes open menus
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMainMenu();
    closeTabsMenu();
    closeMatrixChannelDropdown();
  }
});

// Terminal Footer Event Wiring
terminalFooterHeader?.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target.closest('.term-header-actions')) return;
  toggleTerminalFooter();
});

btnTermToggle?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleTerminalFooter();
});

btnTermMaximize?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!terminalFooter) return;
  if (terminalFooter.classList.contains('maximized')) {
    terminalFooter.classList.remove('maximized');
    terminalFooter.classList.add('expanded');
    btnTermMaximize.textContent = '🗖 Maximize';
  } else {
    terminalFooter.classList.remove('collapsed');
    terminalFooter.classList.add('expanded', 'maximized');
    btnTermMaximize.textContent = '🗗 Restore';
    if (btnTermToggle) btnTermToggle.textContent = '▼ Collapse';
  }
  renderTerminalFooterOutput();
});

btnTermClear?.addEventListener('click', (e) => {
  e.stopPropagation();
  sovereignTerminal.clear();
  renderTerminalFooterOutput();
});

terminalFooterForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = terminalFooterInput.value.trim();
  if (val) {
    terminalFooterInput.value = '';
    if (terminalFooter.classList.contains('collapsed')) {
      terminalFooter.classList.remove('collapsed');
      terminalFooter.classList.add('expanded');
      if (btnTermToggle) btnTermToggle.textContent = '▼ Collapse';
    }
    await sovereignTerminal.executeCommand(val);
    renderTerminalFooterOutput();
  }
});

terminalFooterInput?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    const prev = sovereignTerminal.getHistoryPrev();
    if (prev !== null) terminalFooterInput.value = prev;
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    const next = sovereignTerminal.getHistoryNext();
    if (next !== null) terminalFooterInput.value = next;
  }
});

// Shortcut Ctrl+` to toggle footer terminal
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === '`') {
    e.preventDefault();
    toggleTerminalFooter();
  }
});

sovereignTerminal.subscribe(() => {
  renderTerminalFooterOutput();
});

// Toolbar buttons
btnNewTab?.addEventListener('click', () => tabManager.createTab('mesh://home'));
btnBack?.addEventListener('click', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserBack();
  } else {
    tabManager.goBack();
  }
});
btnForward?.addEventListener('click', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserForward();
  } else {
    tabManager.goForward();
  }
});
btnReload?.addEventListener('click', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    nativeBrowserReload();
  } else {
    tabManager.reloadActiveTab();
  }
});

// Drawer toggles
btnToggleMatrix?.addEventListener('click', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && activeTab.url === 'mesh://matrix') {
    return;
  }
  openDrawer(matrixDrawer, btnToggleMatrix);
});

btnMatrixChannelDropdown?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMatrixChannelDropdown();
});

document.getElementById('matrixComboActivePill')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMatrixChannelDropdown();
});

document.getElementById('btnMatrixRenameChannel')?.addEventListener('click', (e) => {
  e.stopPropagation();
  promptRenameChannel(matrixBridge.getActiveChannelId());
});

btnMatrixExpandCenter?.addEventListener('click', () => {
  closeAllDrawers();
  tabManager.createTab('mesh://matrix', 'Matrix Workspace', true);
});

window.addEventListener('mesh:open-matrix-drawer', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && activeTab.url === 'mesh://matrix') {
    tabManager.reloadActiveTab();
  } else {
    openDrawer(matrixDrawer, btnToggleMatrix);
  }
});

window.addEventListener('mesh:matrix-channel-selected', () => {
  updateMatrixToolbarPill();
  const activeTab = tabManager.getActiveTab();
  if (activeTab && activeTab.url === 'mesh://matrix') {
    tabManager.reloadActiveTab();
  } else {
    renderMatrixTimeline(matrixBridge.getMessages());
  }
});

btnToggleLedger?.addEventListener('click', () => openDrawer(ledgerDrawer, btnToggleLedger));
btnToggleWasm?.addEventListener('click', () => openDrawer(wasmDrawer, btnToggleWasm));

btnCloseMatrix?.addEventListener('click', closeAllDrawers);
btnCloseLedger?.addEventListener('click', closeAllDrawers);
btnCloseWasm?.addEventListener('click', closeAllDrawers);
btnCloseCardStudio?.addEventListener('click', closeAllDrawers);

// Mobile bottom bar buttons
mNavHome?.addEventListener('click', () => {
  closeAllDrawers();
  tabManager.navigateActiveTab('mesh://home');
});
mNavTabs?.addEventListener('click', () => {
  tabManager.createTab('mesh://home');
});
mNavMatrix?.addEventListener('click', () => {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && activeTab.url === 'mesh://matrix') {
    return;
  }
  openDrawer(matrixDrawer, btnToggleMatrix);
});
mNavLedger?.addEventListener('click', () => openDrawer(ledgerDrawer, btnToggleLedger));

// ==============================================================================
// DevTools Side-Panel Orchestration & Resizing
// ==============================================================================

function syncActiveChildWebviewGeometry(): void {
  const activeTab = tabManager.getActiveTab();
  if (activeTab && (activeTab.url.startsWith('http://') || activeTab.url.startsWith('https://'))) {
    const slot = document.getElementById('childWebviewSlot');
    if (slot) {
      const rect = slot.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        nativeBrowserResize(rect.left, rect.top, rect.width, rect.height);
      }
    }
  }
}

devToolsPanel.subscribe(() => {
  renderDevToolsPanel(navSidePanel);
  if (btnToggleSidePanel) {
    if (devToolsPanel.isPanelOpen()) {
      btnToggleSidePanel.classList.add('active-glow');
    } else {
      btnToggleSidePanel.classList.remove('active-glow');
    }
  }
  // Sync child webview geometry when side panel toggles
  syncActiveChildWebviewGeometry();
  setTimeout(syncActiveChildWebviewGeometry, 120);
  setTimeout(syncActiveChildWebviewGeometry, 300);
});
renderDevToolsPanel(navSidePanel);

btnToggleSidePanel?.addEventListener('click', () => {
  devToolsPanel.togglePanel();
});

// Shortcut Ctrl+B / Cmd+B for sidepanel toggle
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
    e.preventDefault();
    devToolsPanel.togglePanel();
  }
});

// Sidepanel Resizer Drag Logic
let isResizing = false;
sidePanelResizer?.addEventListener('mousedown', () => {
  isResizing = true;
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
});

window.addEventListener('mousemove', (e) => {
  if (!isResizing) return;
  const newWidth = e.clientX;
  devToolsPanel.setWidth(newWidth);
  navSidePanel.style.width = `${newWidth}px`;
  syncActiveChildWebviewGeometry();
});

window.addEventListener('mouseup', () => {
  if (isResizing) {
    isResizing = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    syncActiveChildWebviewGeometry();
  }
});

console.log('Mesh Browser initialized in Tauri 2.0 substrate with Sovereign DevTools & DOM-FS.');
