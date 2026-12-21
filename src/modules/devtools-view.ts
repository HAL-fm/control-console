/**
 * Sovereign DevTools View Component for Mesh Browser.
 * Renders the Navigation Side-Panel with DOM-FS, Sovereign Terminal,
 * Package Manager, Native JS REPL, and WASM Build Runtime.
 */

import { devToolsPanel, DevToolsTab } from './devtools-panel';
import { domFS } from './dom-fs';
import { hostFS } from './host-fs';
import { sovereignTerminal } from './sovereign-terminal';
import { packageManager } from './package-manager';
import { nativeJsRuntime, RUNTIME_SNIPPETS } from './native-js-runtime';
import { wasmCompiler, WAT_TEMPLATES } from './wasm-compiler';
import { panelManager } from './panel-manager';
import { codeStudio } from './code-studio';
import { matrixBridge } from './matrix-client';
import { ledger } from './provenance-ledger';
import { stripMarkdown } from './markdown-renderer';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getFileIcon(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'ts':
    case 'js':
      return '⚡';
    case 'rs':
    case 'toml':
      return '⚙️';
    case 'json':
      return '📋';
    case 'html':
    case 'css':
      return '🌐';
    case 'md':
      return '📝';
    default:
      return '📄';
  }
}

export function renderDevToolsPanel(container: HTMLElement): void {
  const isOpen = devToolsPanel.isPanelOpen();
  if (!isOpen) {
    container.classList.add('collapsed');
    container.innerHTML = `
      <div class="sidepanel-collapsed-strip" id="btnExpandSidePanel" title="Expand Left-Side Panel (Ctrl+B)">
        <span class="collapsed-icon">🛠️</span>
        <span class="collapsed-title">LSP COCKPIT</span>
      </div>
    `;
    container.querySelector('#btnExpandSidePanel')?.addEventListener('click', () => {
      devToolsPanel.setOpen(true);
    });
    return;
  }

  container.classList.remove('collapsed');
  container.style.width = `${devToolsPanel.getWidth()}px`;

  const activeTab = devToolsPanel.getActiveTab();
  const currentPath = devToolsPanel.getSelectedDomPath();

  container.innerHTML = `
    <!-- Sidepanel Header & LSP Menu -->
    <div class="sidepanel-header">
      <div class="lsp-selector-container">
        <select id="lsp_menu" class="lsp-select-menu" aria-label="Left-Side Panel Navigation Menu">
          <option value="hostfs" ${activeTab === 'hostfs' ? 'selected' : ''}>📂 Host-FS</option>
          <option value="domfs" ${activeTab === 'domfs' ? 'selected' : ''}>📁 DOM-FS</option>
          <option value="matrix" ${activeTab === 'matrix' ? 'selected' : ''}>💬 Matrix Home Room</option>
          <option value="ledger" ${activeTab === 'ledger' ? 'selected' : ''}>📜 Ledger</option>
        </select>
      </div>

      <div style="display:flex; align-items:center; gap:4px; margin-left:auto;">
        <button type="button" class="icon-btn" id="btnPromoteCurrentPanel" title="Promote Panel to Main Workspace Tab" style="width: 26px; height: 26px; font-size: 0.85rem; color: var(--accent-blue);">
          ↗
        </button>
        <button type="button" class="icon-btn" id="btnCloseSidePanel" title="Collapse Side Panel (Ctrl+B)" style="width: 26px; height: 26px; font-size: 0.8rem;">
          ◀
        </button>
      </div>
    </div>

    <!-- Active Tab Body -->
    <div class="sidepanel-body">
      ${activeTab === 'hostfs' ? renderHostFsTab() : ''}
      ${activeTab === 'domfs' ? renderDomFsTab(currentPath) : ''}
      ${activeTab === 'matrix' ? renderMatrixTab() : ''}
      ${activeTab === 'ledger' ? renderLedgerTab() : ''}
      ${activeTab === 'terminal' ? renderTerminalTab() : ''}
      ${activeTab === 'packages' ? renderPackagesTab() : ''}
      ${activeTab === 'jsrepl' ? renderJsReplTab() : ''}
      ${activeTab === 'wasm' ? renderWasmTab() : ''}
    </div>
  `;

  attachDevToolsEvents(container);
}

// ==============================================================================
// 1. DOM-FS Tab Rendering (DOM as a Virtual Filesystem)
// ==============================================================================

function renderDomFsTab(currentPath: string): string {
  const listing = domFS.listDirectory(currentPath);
  const selectedFile = devToolsPanel.getSelectedFile();
  let fileContent = '';
  try {
    fileContent = domFS.readFile(currentPath, selectedFile);
  } catch {
    fileContent = '// Error reading virtual file';
  }

  const breadcrumbs = currentPath.split('/').filter(Boolean);

  return `
    <div class="domfs-container">
      <!-- Breadcrumb Bar -->
      <div class="domfs-breadcrumb-bar">
        <span class="domfs-crumb" data-crumb-path="/">/ (doc)</span>
        ${breadcrumbs
          .map((b, idx) => {
            const subPath = '/' + breadcrumbs.slice(0, idx + 1).join('/');
            return `<span>/</span><span class="domfs-crumb ${idx === breadcrumbs.length - 1 ? 'active' : ''}" data-crumb-path="${subPath}">${b}</span>`;
          })
          .join('')}
      </div>

      <!-- Toolbar: Query selector & highlight -->
      <div class="domfs-toolbar">
        <input type="text" class="domfs-search-input" id="domQueryInput" placeholder="Query selector (e.g. #app, button, .tab-item)..." />
        <button type="button" class="primary-btn" id="btnDomQuery" style="padding: 4px 10px; font-size: 0.76rem;">Query</button>
        <button type="button" class="icon-btn" id="btnHighlightNode" title="Highlight active node on screen" style="width: 30px; height: 30px;">🎯</button>
      </div>

      <!-- DOM-FS Split: Left Directory Tree / Right Virtual File Viewer -->
      <div class="domfs-split">
        <!-- Directory Elements Tree -->
        <div class="domfs-tree-pane">
          <div class="domfs-pane-title">
            <span>Subdirectories (Children: ${listing.directories.length})</span>
            ${currentPath !== '/' ? `<button type="button" class="studio-action-btn" id="btnDomCdUp" title="Go up to parent (cd ..)" style="font-size:0.7rem; width:auto; padding:1px 6px;">↑ Up</button>` : ''}
          </div>

          <div class="domfs-tree-list">
            ${listing.directories.length === 0 ? `
              <div style="font-size:0.76rem; color:var(--fg-dim); font-style:italic; padding:6px 8px;">(Leaf node — no child directories)</div>
            ` : listing.directories.map((dir) => `
              <div class="domfs-tree-item" data-dom-dir="${dir.path}">
                <span class="domfs-dir-icon">📁</span>
                <span class="domfs-dir-name">${dir.name}</span>
                <span class="domfs-tag-badge">&lt;${dir.tag}&gt;</span>
                ${dir.childCount > 0 ? `<span class="domfs-child-pill">${dir.childCount}</span>` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <!-- Virtual File Inspector -->
        <div class="domfs-file-pane">
          <div class="domfs-pane-title">
            <span>Virtual Files</span>
            <span style="font-size: 0.7rem; color: var(--fg-dim);">${selectedFile}</span>
          </div>

          <div class="domfs-file-pills">
            ${listing.files.map((f) => `
              <button type="button" class="domfs-file-btn ${f.name === selectedFile ? 'active' : ''}" data-file-select="${f.name}">
                📄 ${f.name}
              </button>
            `).join('')}
          </div>

          <div class="domfs-editor-box">
            <textarea class="domfs-textarea" id="domFileEditor" spellcheck="false">${fileContent}</textarea>
            <div class="domfs-editor-actions">
              <span style="font-size:0.7rem; color:var(--fg-dim);">
                ${['innerText.txt', 'innerHTML.html', 'attributes.json', 'dataset.json'].includes(selectedFile) ? '✏️ Writable (Live DOM update)' : '🔒 Read-only virtual file'}
              </span>
              ${['innerText.txt', 'innerHTML.html', 'attributes.json', 'dataset.json'].includes(selectedFile) ? `
                <button type="button" class="primary-btn" id="btnSaveDomFile" style="padding: 2px 10px; font-size: 0.74rem;">Save to DOM</button>
              ` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==============================================================================
// 1b. Host-FS Tab Rendering (Cascading Workstation Disk Tree)
// ==============================================================================

function renderCascadingHostFs(dirPath = '.', depth = 0): string {
  const listing = hostFS.getCachedListing(dirPath) || (dirPath === hostFS.getCurrentPath() ? hostFS.getCurrentListing() : undefined);
  if (!listing) return '';
  const selectedPath = hostFS.getSelectedFilePath();

  let html = '';
  // Directories first
  for (const dir of listing.directories) {
    const isExpanded = hostFS.isDirExpanded(dir.path);
    html += `
      <div class="tree-item tree-dir ${isExpanded ? 'expanded' : ''}" data-host-tree-dir="${dir.path}" style="padding-left: ${depth * 14 + 8}px;">
        <span class="tree-toggle-arrow">${isExpanded ? '▼' : '▶'}</span>
        <span class="tree-icon">📁</span>
        <span class="tree-label">${dir.name}</span>
      </div>
    `;
    if (isExpanded) {
      html += renderCascadingHostFs(dir.path, depth + 1);
    }
  }

  // Files
  for (const f of listing.files) {
    const isSelected = f.path === selectedPath;
    html += `
      <div class="tree-item tree-file ${isSelected ? 'selected' : ''}" data-host-tree-file="${f.path}" style="padding-left: ${depth * 14 + 22}px;">
        <span class="tree-icon">${getFileIcon(f.extension || '')}</span>
        <span class="tree-label">${f.name}</span>
        <span class="tree-meta">${f.size > 1024 ? Math.round(f.size / 1024) + ' KB' : f.size + ' B'}</span>
      </div>
    `;
  }
  return html;
}

function renderHostFsTab(): string {
  const selectedPath = hostFS.getSelectedFilePath();
  const selectedContent = hostFS.getSelectedFileContent();
  const isModified = hostFS.getIsModified();

  return `
    <div class="domfs-container">
      <!-- Cascading Tree Header Toolbar -->
      <div class="hostfs-toolbar-bar">
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="font-weight:600; font-size:0.78rem; color:var(--fg-strong);">📂 Host-FS</span>
          <span class="domfs-tag-badge">workspace:/</span>
        </div>
        <div style="display:flex; gap:4px; margin-left:auto;">
          <button type="button" class="studio-action-btn" id="btnHostRefreshTree" title="Rescan disk tree" style="font-size:0.7rem; width:auto; padding:2px 8px;">🔄 Rescan</button>
        </div>
      </div>

      <!-- Split View: Cascading Tree & File Inspector -->
      <div class="hostfs-cascading-layout">
        <!-- Cascading Tree Pane -->
        <div class="hostfs-tree-pane" id="hostFsTreePane">
          ${renderCascadingHostFs('.', 0)}
        </div>

        <!-- File Editor & Viewer Pane -->
        <div class="hostfs-inspector-pane">
          <div class="domfs-pane-title">
            <span>${selectedPath ? `Host File: ${selectedPath}` : 'Select file to inspect'}</span>
            ${isModified ? '<span style="color:var(--accent-gold); font-size:0.7rem; font-weight:700;">● MODIFIED</span>' : ''}
          </div>

          ${selectedPath ? `
            <div class="domfs-editor-box" style="height:100%;">
              <textarea class="domfs-textarea" id="hostFileEditor" spellcheck="false">${selectedContent}</textarea>
              <div class="domfs-editor-actions">
                <span style="font-size:0.7rem; color:var(--fg-dim);">
                  Local Disk Substrate: <strong>${selectedPath}</strong>
                </span>
                <div style="display:flex; align-items:center; gap:6px;">
                  <button type="button" class="studio-action-btn" id="btnOpenInNeovim" title="Open buffer in Neovim & Git Studio" style="font-size:0.72rem; padding:2px 8px; width:auto; border-color:var(--accent-cyan); color:var(--accent-cyan);">⌨️ Open in Neovim</button>
                  <button type="button" class="primary-btn" id="btnSaveHostFile" style="padding: 2px 10px; font-size: 0.74rem;">💾 Save to Disk</button>
                </div>
              </div>
            </div>
          ` : `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:var(--fg-dim); font-size:0.78rem; gap:6px; padding:20px; text-align:center;">
              <span style="font-size:1.6rem;">📂</span>
              <span style="color:var(--fg-strong); font-weight:600;">Cascading Host Filesystem</span>
              <span style="font-size:0.72rem; color:var(--fg-muted);">Click any directory arrow to expand, or click a file to preview and edit in real time.</span>
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

// ==============================================================================
// 1c. Matrix Spaces, Rooms & Direct Messages Tab (LSP Cockpit)
// ==============================================================================

function renderMatrixTab(): string {
  const activeChannelId = matrixBridge.getActiveChannelId();
  const spaces = matrixBridge.getSpaces();
  const dms = matrixBridge.getDirectMessages();
  const cfg = matrixBridge.getConfig();

  return `
    <div class="lsp-matrix-cockpit">
      <!-- Top Pane: Spaces & Rooms -->
      <div class="lsp-matrix-pane lsp-matrix-spaces-pane">
        <div class="lsp-matrix-pane-header">
          <div style="display:flex; align-items:center; gap:6px;">
            <span>🌐</span>
            <span style="font-weight:700; font-size:0.74rem; letter-spacing:0.04em; text-transform:uppercase; color:var(--fg-strong);">Spaces & Rooms</span>
          </div>
          <span class="domfs-child-pill" title="Homeserver: ${cfg.homeserverUrl}">${cfg.isConnected ? '● Online' : '○ Standby'}</span>
        </div>

        <div class="lsp-matrix-tree-body">
          ${spaces.map((space) => {
            const channels = matrixBridge.getChannelsForSpace(space.id);
            return `
              <div class="lsp-matrix-space-group">
                <div class="lsp-matrix-space-title">
                  <span style="font-size: 0.85rem;">${space.icon}</span>
                  <span style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(space.name)}</span>
                </div>
                <div class="lsp-matrix-room-list">
                  ${channels.map((ch) => {
                    const isActive = ch.id === activeChannelId;
                    const friendlyName = matrixBridge.getFriendlyChannelName(ch.id);
                    const cleanHandle = matrixBridge.getCleanHandle(ch.id);
                    return `
                      <div class="lsp-matrix-room-item ${isActive ? 'active' : ''}" data-matrix-channel="${ch.id}" title="${escapeHtml(ch.topic || friendlyName)}">
                        <span class="room-icon">${ch.avatarEmoji || '#'}</span>
                        <div class="room-info">
                          <span class="room-name">${escapeHtml(friendlyName)}</span>
                          <span class="matrix-handle-tag" style="margin-top:2px; font-size:0.62rem;">${escapeHtml(cleanHandle)}</span>
                        </div>
                        ${(ch.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${ch.unreadCount}</span>` : ''}
                        <div class="room-actions">
                          <button type="button" class="room-action-btn" data-matrix-center="${ch.id}" title="Open Full-Width in Center View">⤢</button>
                          <button type="button" class="room-action-btn" data-matrix-popout="${ch.id}" title="Open in Right Drawer Popout">⇥</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Divider -->
      <div class="lsp-matrix-pane-divider"></div>

      <!-- Bottom Pane: Direct Messages (DMs) -->
      <div class="lsp-matrix-pane lsp-matrix-dms-pane">
        <div class="lsp-matrix-pane-header">
          <div style="display:flex; align-items:center; gap:6px;">
            <span>💬</span>
            <span style="font-weight:700; font-size:0.74rem; letter-spacing:0.04em; text-transform:uppercase; color:var(--fg-strong);">Direct Messages (DMs)</span>
          </div>
          <span class="domfs-child-pill">${dms.length} participants</span>
        </div>

        <div class="lsp-matrix-dm-list">
          ${dms.map((dm) => {
            const isActive = dm.id === activeChannelId;
            const friendlyName = matrixBridge.getFriendlyChannelName(dm.id);
            const cleanHandle = matrixBridge.getCleanHandle(dm.id);
            return `
              <div class="lsp-matrix-dm-item ${isActive ? 'active' : ''}" data-matrix-channel="${dm.id}" title="${escapeHtml(dm.topic || friendlyName)}">
                <div class="dm-avatar-wrapper">
                  <span class="dm-avatar">${dm.avatarEmoji || '👤'}</span>
                  <span class="dm-status-dot"></span>
                </div>
                <div class="dm-info">
                  <div class="dm-header-row">
                    <span class="dm-name">${escapeHtml(friendlyName)}</span>
                    <span class="dm-time">${dm.lastMessageTime || ''}</span>
                  </div>
                  <div class="dm-snippet-row">
                    <span class="matrix-handle-tag" style="font-size:0.6rem; padding:0 3px;">${escapeHtml(cleanHandle)}</span>
                    <span class="dm-snippet" style="margin-left:4px;">${escapeHtml(stripMarkdown(dm.lastMessage || ''))}</span>
                    ${(dm.unreadCount || 0) > 0 ? `<span class="room-unread-pill">${dm.unreadCount}</span>` : ''}
                  </div>
                </div>
                <div class="room-actions">
                  <button type="button" class="room-action-btn" data-matrix-center="${dm.id}" title="Open Full-Width in Center View">⤢</button>
                  <button type="button" class="room-action-btn" data-matrix-popout="${dm.id}" title="Open in Right Drawer Popout">⇥</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Cockpit Footer -->
      <div class="lsp-matrix-footer">
        <button type="button" class="primary-btn" id="btnLspOpenMatrixFull" style="padding: 7px 12px; font-size: 0.74rem; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;">
          <span>🖥️</span>
          <span>Open Full-Width Matrix Tab</span>
        </button>
      </div>
    </div>
  `;
}

// ==============================================================================
// 1d. Ledger Tab (LSP Integration, renamed from HAL-fm Provenance Ledger)
// ==============================================================================

function renderLedgerTab(): string {
  const events = ledger.getEvents();

  return `
    <div class="lsp-ledger-container">
      <div class="lsp-ledger-header">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:1rem;">📜</span>
          <div style="display:flex; flex-direction:column;">
            <span style="font-weight:700; font-size:0.8rem; color:var(--fg-strong);">Ledger</span>
            <span style="font-size:0.7rem; color:var(--fg-muted);">CloudEvents v1.0 Attestations</span>
          </div>
        </div>
        <div style="display:flex; gap:4px; margin-left:auto;">
          <button type="button" class="studio-action-btn" id="btnLspExportLedger" style="font-size:0.7rem; padding:2px 8px; width:auto;">📥 Export</button>
          <button type="button" class="studio-action-btn delete" id="btnLspClearLedger" style="font-size:0.7rem; padding:2px 8px; width:auto;">🧹 Clear</button>
        </div>
      </div>

      <div class="lsp-ledger-stream" id="lspLedgerStream">
        ${events.length === 0 ? `
          <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:var(--fg-dim); font-size:0.78rem; text-align:center; padding:20px;">
            <span style="font-size:1.6rem; margin-bottom:4px;">📜</span>
            <span>No events recorded yet.</span>
            <span style="font-size:0.72rem; color:var(--fg-muted); margin-top:2px;">User actions, OpenBao tokens, and Host-FS writes stream here.</span>
          </div>
        ` : events.slice(0, 50).map((ev) => `
          <div class="lsp-ledger-entry">
            <div class="ledger-row">
              <span class="ledger-tag">${ev.type.replace('org.halfm.', '')}</span>
              <span class="ledger-timestamp">${new Date(ev.time).toLocaleTimeString()}</span>
            </div>
            <div class="ledger-action">${ev.data.action}: <span style="color:var(--accent-cyan); font-family:var(--font-mono);">${ev.data.resource}</span></div>
            ${ev.data.contentDigest ? `<div class="ledger-digest">SHA: ${ev.data.contentDigest.slice(0, 24)}...</div>` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// ==============================================================================
// 2. Sovereign Terminal Tab
// ==============================================================================

function renderTerminalTab(): string {
  const lines = sovereignTerminal.getLines();

  return `
    <div class="terminal-container">
      <div class="terminal-quick-bar">
        <span style="font-size:0.72rem; color:var(--fg-dim); font-weight:700;">QUICK CMDS:</span>
        <button type="button" class="term-quick-btn" data-term-cmd="ls">ls</button>
        <button type="button" class="term-quick-btn" data-term-cmd="pwd">pwd</button>
        <button type="button" class="term-quick-btn" data-term-cmd="cat attributes.json">cat attributes.json</button>
        <button type="button" class="term-quick-btn" data-term-cmd="pkg list">pkg list</button>
        <button type="button" class="term-quick-btn" data-term-cmd="wasm status">wasm status</button>
        <button type="button" class="term-quick-btn" data-term-cmd="git status">git status</button>
        <button type="button" class="term-quick-btn" data-term-cmd="help">help</button>
        <button type="button" class="term-quick-btn" data-term-cmd="clear" style="margin-left:auto;">clear</button>
      </div>

      <div class="terminal-viewport" id="terminalOutput">
        ${lines.map((l) => `
          <div class="term-line ${l.type}">
            ${l.content}
          </div>
        `).join('')}
      </div>

      <form class="terminal-input-bar" id="termInputForm">
        <span class="term-prompt">mesh:${domFS.getCurrentPath()}$&nbsp;</span>
        <input type="text" class="term-input" id="termCmdInput" autocomplete="off" spellcheck="false" placeholder="Type sovereign command (ls, cd, cat, js, pkg, wasm, help)..." />
      </form>
    </div>
  `;
}

// ==============================================================================
// 3. Package Manager (pkg / mpm) Tab
// ==============================================================================

function renderPackagesTab(): string {
  const installed = packageManager.getInstalledPackages();

  return `
    <div class="packages-container">
      <div class="packages-header">
        <div>
          <span style="font-weight: 700; color: var(--fg-strong); font-size: 0.9rem;">Mesh Package Manager (mpm)</span>
          <div style="font-size: 0.74rem; color: var(--fg-dim);">Installed: ${installed.length} packages | Active Registry: ${packageManager.getRegistryCdn()}</div>
        </div>
      </div>

      <!-- Registry CDN Configuration -->
      <div style="display:flex; align-items:center; gap:8px; background:rgba(255,255,255,0.03); padding:6px 10px; border-radius:var(--radius-xs); border:1px solid var(--line-subtle);">
        <span style="font-size:0.72rem; color:var(--fg-dim); white-space:nowrap;">Registry CDN:</span>
        <input type="text" class="studio-input" id="pkgRegistryCdn" value="${packageManager.getRegistryCdn()}" style="flex:1; height:24px; font-size:0.74rem; font-family:var(--font-mono);" />
        <button type="button" class="studio-action-btn" id="btnSavePkgCdn" style="width:auto; padding:0 8px; height:24px; font-size:0.7rem;">Save</button>
      </div>

      <!-- Install Package Bar -->
      <form class="pkg-install-bar" id="pkgInstallForm">
        <input type="text" class="studio-input" id="pkgInstallInput" placeholder="Enter npm / ESM package (e.g. dayjs, zod, canvas-confetti)..." style="flex:1; font-size:0.8rem;" required />
        <button type="submit" class="primary-btn" style="padding: 0 14px; font-size: 0.78rem;">+ Install</button>
      </form>

      <!-- Quick Install Chips -->
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-size:0.7rem; color:var(--fg-dim);">Quick Add:</span>
        <button type="button" class="term-quick-btn" data-quick-pkg="dayjs">+ dayjs</button>
        <button type="button" class="term-quick-btn" data-quick-pkg="canvas-confetti">+ canvas-confetti</button>
        <button type="button" class="term-quick-btn" data-quick-pkg="zod">+ zod</button>
      </div>

      <!-- Installed Packages List -->
      <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 6px;">
        <span style="font-size: 0.76rem; font-weight: 700; color: var(--fg-strong); text-transform: uppercase;">Installed Modules</span>

        <div style="display: flex; flex-direction: column; gap: 6px;">
          ${installed.map((pkg) => `
            <div class="pkg-card">
              <div class="pkg-card-header">
                <div style="display:flex; align-items:center; gap:8px;">
                  <span style="font-weight:700; color:var(--fg-strong); font-size:0.82rem;">${pkg.name}</span>
                  <span style="color:var(--fg-dim); font-size:0.72rem;">v${pkg.version}</span>
                  <span class="security-badge ${pkg.type === 'wasm' ? 'internal' : 'secure'}" style="font-size:0.62rem; padding:1px 5px;">${pkg.type.toUpperCase()}</span>
                </div>
                <button type="button" class="studio-action-btn delete" data-uninstall-pkg="${pkg.name}" title="Uninstall package">🗑️</button>
              </div>
              <div style="font-size:0.74rem; color:var(--fg-muted); line-height:1.3;">${pkg.description}</div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.7rem; color:var(--fg-dim); margin-top:2px;">
                <span>Size: ${pkg.size} • ${pkg.license}</span>
                <span>Exports: [${pkg.exports.slice(0, 3).join(', ')}${pkg.exports.length > 3 ? '...' : ''}]</span>
              </div>
            </div>
          `).join('')}

          ${installed.length === 0 ? `
            <div style="font-size: 0.76rem; color: var(--fg-dim); font-style: italic; padding: 14px; text-align: center; background: rgba(0,0,0,0.2); border-radius: var(--radius-xs); border: 1px dashed var(--line-subtle);">
              No packages installed yet. Use the registry install bar above to dynamically load ESM or WASM modules into the browser runtime.
            </div>
          ` : ''}
        </div>
      </div>
    </div>
  `;
}

// ==============================================================================
// 4. Native JS Runtime Tab
// ==============================================================================

function renderJsReplTab(): string {
  const results = nativeJsRuntime.getResults();

  return `
    <div class="jsrepl-container">
      <div class="jsrepl-toolbar">
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="font-size:0.76rem; font-weight:700; color:var(--fg-strong);">Snippets:</span>
          <select id="jsSnippetSelect" class="studio-select" style="font-size:0.76rem; padding:2px 8px; width:auto;">
            ${RUNTIME_SNIPPETS.map((s) => `<option value="${s.id}">${s.name} (${s.category})</option>`).join('')}
          </select>
        </div>
        <button type="button" class="primary-btn" id="btnRunJsScript" style="padding: 4px 14px; font-size: 0.78rem;">▶ Run (Async)</button>
      </div>

      <div class="jsrepl-editor-box">
        <textarea class="jsrepl-textarea" id="jsCodeInput" spellcheck="false">${RUNTIME_SNIPPETS[0].code}</textarea>
      </div>

      <div class="jsrepl-results-pane">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span style="font-size:0.74rem; font-weight:700; color:var(--fg-strong); text-transform:uppercase;">Console Stream & Return Values</span>
          <button type="button" class="studio-action-btn" id="btnClearJsResults" style="font-size:0.7rem; width:auto; padding:1px 6px;">Clear</button>
        </div>

        <div class="jsrepl-output-list">
          ${results.length === 0 ? `
            <div style="font-size:0.76rem; color:var(--fg-dim); font-style:italic;">No scripts executed yet. Click "▶ Run (Async)" above.</div>
          ` : results.map((r) => `
            <div class="jsrepl-result-item ${r.success ? 'success' : 'error'}">
              <div style="display:flex; justify-content:space-between; font-size:0.7rem; color:var(--fg-dim);">
                <span>${r.timestamp}</span>
                <span>${r.durationMs}ms</span>
              </div>
              ${r.logs.map((l) => `
                <div class="jsrepl-log-line ${l.level}">${l.message}</div>
              `).join('')}
              ${r.returnValue !== undefined ? `
                <div class="jsrepl-return-line">↳ Return: ${JSON.stringify(r.returnValue, null, 2)}</div>
              ` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

// ==============================================================================
// 5. WASM Build Runtime Tab
// ==============================================================================

function renderWasmTab(): string {
  const selectedTemplateId = devToolsPanel.getSelectedWatTemplateId();
  const currentTpl = WAT_TEMPLATES.find((t) => t.id === selectedTemplateId) || WAT_TEMPLATES[0];
  const comp = wasmCompiler.getLatestCompilation();
  const history = wasmCompiler.getInvocationHistory();

  return `
    <div class="wasm-build-container">
      <div class="wasm-build-toolbar">
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="font-size:0.76rem; font-weight:700; color:var(--fg-strong);">Template:</span>
          <select id="watTemplateSelect" class="studio-select" style="font-size:0.76rem; padding:2px 8px; width:auto;">
            ${WAT_TEMPLATES.map((t) => `<option value="${t.id}" ${t.id === selectedTemplateId ? 'selected' : ''}>${t.name}</option>`).join('')}
          </select>
        </div>
        <button type="button" class="primary-btn" id="btnCompileWat" style="padding: 4px 14px; font-size: 0.78rem;">⚡ Compile WAT -> WASM</button>
      </div>

      <!-- WAT Source Editor -->
      <div class="wasm-editor-box">
        <textarea class="wasm-wat-textarea" id="watSourceInput" spellcheck="false">${currentTpl.wat}</textarea>
      </div>

      <!-- Compilation Summary & Invoke Box -->
      ${comp ? `
        <div class="wasm-comp-summary">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.76rem;">
            <span style="font-weight:700; color:var(--accent-emerald);">✓ Binary Module Compiled</span>
            <span style="color:var(--fg-dim);">${comp.bytecode.length} bytes in ${comp.durationMs}ms</span>
          </div>

          <!-- Function Invoker -->
          <div class="wasm-invoker-row">
            <select id="wasmFuncSelect" class="studio-select" style="font-size:0.76rem; padding:2px 8px;">
              ${comp.exports.map((e) => `<option value="${e.name}">${e.name}()</option>`).join('')}
            </select>
            <input type="text" class="studio-input" id="wasmArgsInput" value="${currentTpl.defaultArgs.join(', ')}" placeholder="e.g. 42, 58" style="width: 110px; font-size:0.76rem; padding:4px 8px;" />
            <button type="button" class="primary-btn" id="btnInvokeWasmExport" style="padding: 3px 12px; font-size: 0.76rem;">Invoke Export</button>
          </div>

          <!-- Latest Invocations -->
          ${history.length > 0 ? `
            <div style="display:flex; flex-direction:column; gap:4px; margin-top:6px;">
              ${history.slice(0, 3).map((h) => `
                <div style="font-family:var(--font-mono); font-size:0.74rem; background:#0a0e14; padding:4px 8px; border-radius:var(--radius-xs); border:1px solid var(--line-subtle); display:flex; justify-content:space-between;">
                  <span style="color:var(--accent-cyan);">${h.functionName}(${h.args.join(', ')}) = <strong>${String(h.returnValue)}</strong></span>
                  <span style="color:var(--fg-dim);">${h.durationUs}µs</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <!-- Hexdump / Disassembly Box -->
          <div style="margin-top:8px;">
            <div style="font-size:0.72rem; color:var(--fg-dim); font-weight:700; text-transform:uppercase; margin-bottom:4px;">WASM Bytecode Hexdump</div>
            <pre class="wasm-hex-box">${comp.hexDump}</pre>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

// ==============================================================================
// Event Wiring
// ==============================================================================

function attachDevToolsEvents(container: HTMLElement): void {
  // Tab Switching
  container.querySelectorAll('[data-side-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-side-tab') as DevToolsTab;
      devToolsPanel.setActiveTab(tab);
      renderDevToolsPanel(container);
    });
  });

  // LSP Dropdown Menu Change Listener
  const lspSelect = container.querySelector('#lsp_menu') as HTMLSelectElement;
  lspSelect?.addEventListener('change', () => {
    devToolsPanel.setActiveTab(lspSelect.value as DevToolsTab);
    renderDevToolsPanel(container);
  });

  // Close Sidepanel Button
  container.querySelector('#btnCloseSidePanel')?.addEventListener('click', () => {
    devToolsPanel.setOpen(false);
    renderDevToolsPanel(container);
  });

  // Promote Panel Button
  container.querySelector('#btnPromoteCurrentPanel')?.addEventListener('click', () => {
    const tab = devToolsPanel.getActiveTab();
    if (tab === 'hostfs') panelManager.promotePanel('hostfs');
    else if (tab === 'domfs') panelManager.promotePanel('domfs');
    else if (tab === 'matrix') panelManager.promotePanel('matrix');
    else if (tab === 'ledger') panelManager.promotePanel('ledger');
    else panelManager.promotePanel(tab);
  });

  const activeTab = devToolsPanel.getActiveTab();

  // 1. DOM-FS Events
  if (activeTab === 'domfs') {
    // Breadcrumb clicks
    container.querySelectorAll('[data-crumb-path]').forEach((crumb) => {
      crumb.addEventListener('click', () => {
        const path = crumb.getAttribute('data-crumb-path')!;
        devToolsPanel.setSelectedDomPath(path);
        renderDevToolsPanel(container);
      });
    });

    // Directory tree item clicks
    container.querySelectorAll('[data-dom-dir]').forEach((item) => {
      item.addEventListener('click', () => {
        const path = item.getAttribute('data-dom-dir')!;
        devToolsPanel.setSelectedDomPath(path);
        renderDevToolsPanel(container);
      });
    });

    // Cd Up
    container.querySelector('#btnDomCdUp')?.addEventListener('click', () => {
      domFS.setCurrentPath('..');
      devToolsPanel.setSelectedDomPath(domFS.getCurrentPath());
      renderDevToolsPanel(container);
    });

    // Query selector input
    const queryInput = container.querySelector('#domQueryInput') as HTMLInputElement;
    container.querySelector('#btnDomQuery')?.addEventListener('click', () => {
      const q = queryInput?.value.trim();
      if (q) {
        const res = domFS.query(q);
        if (res.length > 0) {
          devToolsPanel.setSelectedDomPath(res[0].path);
          renderDevToolsPanel(container);
        } else {
          alert(`No elements found for query: ${q}`);
        }
      }
    });

    // Highlight active node
    container.querySelector('#btnHighlightNode')?.addEventListener('click', () => {
      domFS.highlightNode(devToolsPanel.getSelectedDomPath());
    });

    // Virtual file pill selection
    container.querySelectorAll('[data-file-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const file = btn.getAttribute('data-file-select')!;
        devToolsPanel.setSelectedFile(file);
        renderDevToolsPanel(container);
      });
    });

    // Save live DOM file
    const editor = container.querySelector('#domFileEditor') as HTMLTextAreaElement;
    container.querySelector('#btnSaveDomFile')?.addEventListener('click', () => {
      if (editor) {
        try {
          domFS.writeFile(devToolsPanel.getSelectedDomPath(), devToolsPanel.getSelectedFile(), editor.value);
          alert('✓ Saved to live DOM!');
          renderDevToolsPanel(container);
        } catch (e: unknown) {
          alert(`Error saving to DOM: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    });
  }

  // 1b. Host-FS Cascading Tree Events
  if (activeTab === 'hostfs') {
    // Cascading directory toggle
    container.querySelectorAll('[data-host-tree-dir]').forEach((item) => {
      item.addEventListener('click', async (e) => {
        e.stopPropagation();
        const p = item.getAttribute('data-host-tree-dir')!;
        await hostFS.toggleDirExpanded(p);
        renderDevToolsPanel(container);
      });
    });

    // File selection from cascading tree
    container.querySelectorAll('[data-host-tree-file]').forEach((item) => {
      item.addEventListener('click', async (e) => {
        e.stopPropagation();
        const p = item.getAttribute('data-host-tree-file')!;
        await hostFS.openFile(p);
        renderDevToolsPanel(container);
      });
    });

    // Refresh tree
    container.querySelector('#btnHostRefreshTree')?.addEventListener('click', async () => {
      await hostFS.loadDirectory('.');
      renderDevToolsPanel(container);
    });

    // File editor typing
    const hostEditor = container.querySelector('#hostFileEditor') as HTMLTextAreaElement;
    if (hostEditor) {
      hostEditor.addEventListener('input', () => {
        hostFS.setSelectedFileContent(hostEditor.value);
      });
    }

    // Save file
    container.querySelector('#btnSaveHostFile')?.addEventListener('click', async () => {
      const ok = await hostFS.saveSelectedFile();
      if (ok) {
        alert('✓ File written to host disk!');
        renderDevToolsPanel(container);
      } else {
        alert('Could not save file to disk.');
      }
    });

    // Open in Neovim & Git Studio
    container.querySelector('#btnOpenInNeovim')?.addEventListener('click', () => {
      const filePath = hostFS.getSelectedFilePath();
      const content = hostFS.getSelectedFileContent();
      if (filePath) {
        codeStudio.createNewFile(filePath, content);
        panelManager.promotePanel('studio');
      }
    });
  }

  // 1c. Matrix Spaces, Rooms & DMs Events
  if (activeTab === 'matrix') {
    container.querySelectorAll('[data-matrix-channel]').forEach((el) => {
      el.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.room-actions')) return;
        const channelId = el.getAttribute('data-matrix-channel');
        if (channelId) {
          matrixBridge.setActiveChannelId(channelId);
          renderDevToolsPanel(container);
          window.dispatchEvent(new CustomEvent('mesh:matrix-channel-selected', { detail: { channelId } }));
        }
      });
    });

    container.querySelectorAll('[data-matrix-center]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const chId = btn.getAttribute('data-matrix-center');
        if (chId) {
          matrixBridge.setActiveChannelId(chId);
          renderDevToolsPanel(container);
          window.postMessage({ type: 'mesh:navigate', url: 'mesh://matrix' }, '*');
        }
      });
    });

    container.querySelectorAll('[data-matrix-popout]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const chId = btn.getAttribute('data-matrix-popout');
        if (chId) {
          matrixBridge.setActiveChannelId(chId);
          renderDevToolsPanel(container);
          window.dispatchEvent(new CustomEvent('mesh:open-matrix-drawer', { detail: { channelId: chId } }));
        }
      });
    });

    container.querySelector('#btnLspOpenMatrixFull')?.addEventListener('click', () => {
      window.postMessage({ type: 'mesh:navigate', url: 'mesh://matrix' }, '*');
    });
  }

  // 1d. Ledger Events
  if (activeTab === 'ledger') {
    container.querySelector('#btnLspExportLedger')?.addEventListener('click', () => {
      const events = ledger.getEvents();
      const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    container.querySelector('#btnLspClearLedger')?.addEventListener('click', () => {
      if (confirm('Clear all events from the ledger?')) {
        ledger.clear();
        renderDevToolsPanel(container);
      }
    });
  }

  // 2. Terminal Events
  if (activeTab === 'terminal') {
    const termForm = container.querySelector('#termInputForm') as HTMLFormElement;
    const termInput = container.querySelector('#termCmdInput') as HTMLInputElement;
    const termOut = container.querySelector('#terminalOutput') as HTMLElement;

    if (termOut) termOut.scrollTop = termOut.scrollHeight;

    termForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = termInput.value.trim();
      if (val) {
        termInput.value = '';
        await sovereignTerminal.executeCommand(val);
        renderDevToolsPanel(container);
      }
    });

    // Quick Command Buttons
    container.querySelectorAll('[data-term-cmd]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cmd = btn.getAttribute('data-term-cmd')!;
        await sovereignTerminal.executeCommand(cmd);
        renderDevToolsPanel(container);
      });
    });

    // Up/Down History
    termInput?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = sovereignTerminal.getHistoryPrev();
        if (prev !== null) termInput.value = prev;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = sovereignTerminal.getHistoryNext();
        if (next !== null) termInput.value = next;
      }
    });
  }

  // 3. Package Manager Events
  if (activeTab === 'packages') {
    const pkgForm = container.querySelector('#pkgInstallForm') as HTMLFormElement;
    const pkgInput = container.querySelector('#pkgInstallInput') as HTMLInputElement;

    container.querySelector('#btnSavePkgCdn')?.addEventListener('click', () => {
      const cdnInput = container.querySelector('#pkgRegistryCdn') as HTMLInputElement;
      if (cdnInput && cdnInput.value.trim()) {
        packageManager.setRegistryCdn(cdnInput.value.trim());
        renderDevToolsPanel(container);
      }
    });

    pkgForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = pkgInput.value.trim();
      if (name) {
        pkgInput.value = '';
        await packageManager.installPackage(name);
        renderDevToolsPanel(container);
      }
    });

    container.querySelectorAll('[data-quick-pkg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-quick-pkg')!;
        await packageManager.installPackage(name);
        renderDevToolsPanel(container);
      });
    });

    container.querySelectorAll('[data-uninstall-pkg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-uninstall-pkg')!;
        if (confirm(`Uninstall package "${name}"?`)) {
          packageManager.uninstallPackage(name);
          renderDevToolsPanel(container);
        }
      });
    });
  }

  // 4. Native JS REPL Events
  if (activeTab === 'jsrepl') {
    const snipSelect = container.querySelector('#jsSnippetSelect') as HTMLSelectElement;
    const jsInput = container.querySelector('#jsCodeInput') as HTMLTextAreaElement;

    snipSelect?.addEventListener('change', () => {
      const snip = RUNTIME_SNIPPETS.find((s) => s.id === snipSelect.value);
      if (snip && jsInput) {
        jsInput.value = snip.code;
      }
    });

    container.querySelector('#btnRunJsScript')?.addEventListener('click', async () => {
      if (jsInput) {
        await nativeJsRuntime.execute(jsInput.value);
        renderDevToolsPanel(container);
      }
    });

    container.querySelector('#btnClearJsResults')?.addEventListener('click', () => {
      nativeJsRuntime.clearResults();
      renderDevToolsPanel(container);
    });
  }

  // 5. WASM Build Runtime Events
  if (activeTab === 'wasm') {
    const tplSelect = container.querySelector('#watTemplateSelect') as HTMLSelectElement;
    const watInput = container.querySelector('#watSourceInput') as HTMLTextAreaElement;

    tplSelect?.addEventListener('change', () => {
      devToolsPanel.setSelectedWatTemplateId(tplSelect.value);
      const tpl = WAT_TEMPLATES.find((t) => t.id === tplSelect.value);
      if (tpl && watInput) {
        watInput.value = tpl.wat;
      }
    });

    container.querySelector('#btnCompileWat')?.addEventListener('click', async () => {
      if (watInput) {
        await wasmCompiler.compileWat(watInput.value);
        renderDevToolsPanel(container);
      }
    });

    container.querySelector('#btnInvokeWasmExport')?.addEventListener('click', () => {
      const fnSelect = container.querySelector('#wasmFuncSelect') as HTMLSelectElement;
      const argsInput = container.querySelector('#wasmArgsInput') as HTMLInputElement;

      if (fnSelect && argsInput) {
        const fnName = fnSelect.value;
        const args = argsInput.value
          .split(',')
          .map((a) => parseInt(a.trim(), 10))
          .filter((n) => !isNaN(n));
        try {
          wasmCompiler.invokeExport(fnName, args);
          renderDevToolsPanel(container);
        } catch (e: unknown) {
          alert(`Invocation error: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    });
  }

}
