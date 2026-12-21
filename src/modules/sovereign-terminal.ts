/**
 * Sovereign Developer Terminal for Mesh Browser.
 * Unified CLI combining DOM-FS shell, Native JavaScript REPL,
 * Package Manager (pkg), WASM Compiler, and Epistemic Ledger.
 */

import { domFS } from './dom-fs';
import { packageManager } from './package-manager';
import { nativeJsRuntime } from './native-js-runtime';
import { wasmCompiler } from './wasm-compiler';
import { codeStudio } from './code-studio';
import { trustManager } from './trust-manager';
import { gitProfileManager } from './git-profile-manager';
import { nebulaOverlayClient } from './nebula-client';
import { nebulaCommander } from './nebula-commander';

export interface TerminalOutputLine {
  id: string;
  type: 'input' | 'output' | 'error' | 'success' | 'info' | 'dom';
  content: string;
  timestamp: string;
}

class SovereignTerminalEngine {
  private history: string[] = [];
  private historyIndex = -1;
  private lines: TerminalOutputLine[] = [];
  private listeners: Array<() => void> = [];

  constructor() {
    this.printBanner();
  }

  public getLines(): TerminalOutputLine[] {
    return [...this.lines];
  }

  public clear(): void {
    this.lines = [];
    this.notify();
  }

  public async executeCommand(rawCmd: string): Promise<void> {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;

    this.history.push(trimmed);
    this.historyIndex = this.history.length;

    const currentPwd = domFS.getCurrentPath();
    this.appendLine('input', `mesh:${currentPwd}$ ${trimmed}`);

    try {
      await this.dispatch(trimmed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.appendLine('error', `Error: ${msg}`);
    }

    this.notify();
  }

  public getHistoryPrev(): string | null {
    if (this.history.length === 0) return null;
    if (this.historyIndex > 0) {
      this.historyIndex--;
      return this.history[this.historyIndex];
    }
    return this.history[0];
  }

  public getHistoryNext(): string | null {
    if (this.history.length === 0) return null;
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      return this.history[this.historyIndex];
    }
    this.historyIndex = this.history.length;
    return '';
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

  private appendLine(type: TerminalOutputLine['type'], content: string): void {
    this.lines.push({
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      content,
      timestamp: new Date().toLocaleTimeString(),
    });
  }

  private async dispatch(cmdStr: string): Promise<void> {
    const parts = cmdStr.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    switch (cmd) {
      // ── DOM-FS Filesystem Commands ──
      case 'pwd':
        this.appendLine('output', domFS.getCurrentPath());
        break;

      case 'cd': {
        const target = args[0] || '/';
        const ok = domFS.setCurrentPath(target);
        if (!ok) {
          this.appendLine('error', `cd: no such DOM node directory: ${target}`);
        } else {
          this.appendLine('info', `Working directory: ${domFS.getCurrentPath()}`);
          domFS.highlightNode(domFS.getCurrentPath());
        }
        break;
      }

      case 'ls': {
        const targetPath = args[0] || domFS.getCurrentPath();
        try {
          const listing = domFS.listDirectory(targetPath);
          this.appendLine('info', `DOM Inode: ${listing.currentPath}`);

          // Subdirectories (Child elements)
          if (listing.directories.length > 0) {
            this.appendLine(
              'dom',
              `[DOM Elements / Directories] (${listing.directories.length}):\n` +
                listing.directories.map((d) => `  📁 ${d.name}/ \t<${d.tag}> (${d.childCount} children)`).join('\n')
            );
          } else {
            this.appendLine('output', '  (No child element directories)');
          }

          // Virtual Files
          this.appendLine(
            'output',
            `[Virtual Files] (${listing.files.length}):\n` +
              listing.files.map((f) => `  📄 ${f.name.padEnd(20)} ${String(f.size).padStart(6)} bytes \t// ${f.description}`).join('\n')
          );
        } catch (e: unknown) {
          this.appendLine('error', `ls: ${e instanceof Error ? e.message : String(e)}`);
        }
        break;
      }

      case 'cat': {
        if (!args[0]) {
          this.appendLine('error', 'usage: cat <filename> (e.g. cat tag.meta, cat attributes.json, cat innerText.txt, cat computedStyles.css)');
          return;
        }
        const filename = args[0];
        const content = domFS.readFile(domFS.getCurrentPath(), filename);
        this.appendLine('output', content);
        break;
      }

      case 'touch':
      case 'mkdir': {
        if (!args[0]) {
          this.appendLine('error', 'usage: touch <tag_name> or mkdir <tag_name>');
          return;
        }
        const newElem = domFS.createNode(domFS.getCurrentPath(), args[0], {}, args.slice(1).join(' ') || undefined);
        this.appendLine('success', `Created DOM node <${newElem.tagName.toLowerCase()}> at ${domFS.getPath(newElem)}`);
        break;
      }

      case 'rm': {
        if (!args[0]) {
          this.appendLine('error', 'usage: rm <path_or_selector>');
          return;
        }
        domFS.deleteNode(args[0]);
        this.appendLine('success', `Deleted DOM node: ${args[0]}`);
        break;
      }

      case 'query':
      case '$': {
        if (!args[0]) {
          this.appendLine('error', 'usage: query <css_selector>');
          return;
        }
        const selector = args.join(' ');
        const results = domFS.query(selector);
        if (results.length === 0) {
          this.appendLine('output', `No elements found matching: "${selector}"`);
        } else {
          this.appendLine(
            'success',
            `Found ${results.length} matches:\n` +
              results.map((r, i) => `  [${i + 1}] ${r.path} -> ${r.snippet}`).join('\n')
          );
        }
        break;
      }

      case 'highlight': {
        const path = args[0] || domFS.getCurrentPath();
        domFS.highlightNode(path);
        this.appendLine('success', `Highlighted DOM node: ${path}`);
        break;
      }

      // ── Native JS Runtime & Evaluation ──
      case 'js':
      case 'node':
      case 'eval': {
        const code = args.join(' ');
        if (!code) {
          this.appendLine('error', 'usage: js <code> (e.g. js $$("button").length)');
          return;
        }
        const res = await nativeJsRuntime.execute(code);
        res.logs.forEach((l) => {
          this.appendLine(l.level === 'error' ? 'error' : 'output', l.message);
        });
        if (res.returnValue !== undefined) {
          this.appendLine('success', `↳ ${JSON.stringify(res.returnValue, null, 2)}`);
        }
        this.appendLine('info', `[Executed in ${res.durationMs}ms]`);
        break;
      }

      // ── Package Manager (pkg / mpm) ──
      case 'pkg': {
        const sub = (args[0] || 'list').toLowerCase();
        if (sub === 'list') {
          const installed = packageManager.getInstalledPackages();
          this.appendLine(
            'info',
            `Installed Packages (${installed.length}):\n` +
              installed.map((p) => `  • ${p.name}@${p.version} [${p.type.toUpperCase()}] (${p.size}) - ${p.description}`).join('\n')
          );
        } else if (sub === 'install' || sub === 'add') {
          const name = args[1];
          if (!name) {
            this.appendLine('error', 'usage: pkg install <package_name>');
            return;
          }
          this.appendLine('info', `Installing package "${name}" from registry...`);
          const installed = await packageManager.installPackage(name);
          this.appendLine('success', `✓ Successfully installed ${installed.name}@${installed.version} (${installed.size})`);
        } else if (sub === 'remove' || sub === 'uninstall') {
          const name = args[1];
          if (!name) {
            this.appendLine('error', 'usage: pkg uninstall <package_name>');
            return;
          }
          const ok = packageManager.uninstallPackage(name);
          if (ok) {
            this.appendLine('success', `Uninstalled package "${name}".`);
          } else {
            this.appendLine('error', `Package "${name}" is not installed.`);
          }
        } else if (sub === 'search') {
          const q = args.slice(1).join(' ');
          const found = packageManager.search(q);
          this.appendLine(
            'output',
            `Registry search results (${found.length}):\n` +
              found.map((p) => `  • ${p.name}@${p.version} [${p.status.toUpperCase()}] - ${p.description}`).join('\n')
          );
        } else {
          this.appendLine('error', `Unknown pkg command: ${sub}. Subcommands: list, install, uninstall, search.`);
        }
        break;
      }

      // ── WebAssembly Compiler Commands ──
      case 'wasm': {
        const sub = (args[0] || 'status').toLowerCase();
        if (sub === 'status' || sub === 'info') {
          const comp = wasmCompiler.getLatestCompilation();
          if (!comp) {
            this.appendLine('info', 'No WASM module compiled yet. Type: wasm build <wat>');
          } else {
            this.appendLine(
              'info',
              `Active WASM Module:\n` +
                `  Bytecode size: ${comp.bytecode.length} bytes\n` +
                `  Exports: ${comp.exports.map((e) => e.name).join(', ')}\n` +
                `  Sections: ${comp.sections.map((s) => s.name).join(', ')}\n` +
                `  Compiled at: ${comp.timestamp}`
            );
          }
        } else if (sub === 'run' || sub === 'invoke') {
          const fnName = args[1];
          const fnArgs = args.slice(2).map((a) => parseInt(a, 10));
          if (!fnName) {
            this.appendLine('error', 'usage: wasm run <exported_func_name> [args...]');
            return;
          }
          const res = wasmCompiler.invokeExport(fnName, fnArgs);
          this.appendLine('success', `↳ ${fnName}(${fnArgs.join(', ')}) = ${res.returnValue} [computed in ${res.durationUs}µs]`);
        } else if (sub === 'disasm' || sub === 'hex') {
          const comp = wasmCompiler.getLatestCompilation();
          if (comp) {
            this.appendLine('output', comp.hexDump);
          } else {
            this.appendLine('error', 'No compiled WASM binary available.');
          }
        } else {
          this.appendLine('error', `Unknown wasm command: ${sub}. Subcommands: status, run, disasm.`);
        }
        break;
      }

      // ── First-Class Sovereign Git CLI & Profile Engine ──
      case 'git': {
        const sub = (args[0] || 'status').toLowerCase();

        // 1. Profile Management Commands: git profile [list|use|add|test]
        if (sub === 'profile' || sub === 'profiles') {
          const action = (args[1] || 'list').toLowerCase();
          if (action === 'list') {
            const profiles = gitProfileManager.getProfiles();
            const active = gitProfileManager.getActiveProfile();
            this.appendLine(
              'info',
              `Sovereign Git Profiles (${profiles.length}):\n` +
                profiles
                  .map((p) => {
                    const isActive = p.id === active.id;
                    const mark = isActive ? ' [*ACTIVE]' : '          ';
                    const icon = p.provider === 'forgejo' ? '🦊' : p.provider === 'github' ? '🐙' : '📁';
                    return `  ${mark} ${icon} [${p.id}] ${p.name}\n` +
                           `         Host: ${p.serverUrl} | User: @${p.username}\n` +
                           `         Author: ${p.authorName} <${p.authorEmail}>` +
                           (p.token ? ' (PAT: configured)' : '') +
                           (p.sshKeyPath ? ` (SSH: ${p.sshKeyPath})` : '');
                  })
                  .join('\n\n')
            );
          } else if (action === 'use' || action === 'switch') {
            const targetId = args[2];
            if (!targetId) {
              this.appendLine('error', 'usage: git profile use <profile_id> (e.g. git profile use forgejo-homelab)');
              return;
            }
            const found = gitProfileManager.getProfile(targetId);
            if (!found) {
              this.appendLine('error', `Git profile "${targetId}" not found. Type "git profile list" to view profiles.`);
              return;
            }
            gitProfileManager.setActiveProfile(targetId);
            this.appendLine('success', `✓ Switched active Git profile to: ${found.name} (${found.provider}) <${found.authorEmail}>`);
          } else if (action === 'test') {
            const targetId = args[2] || gitProfileManager.getActiveProfile().id;
            this.appendLine('info', `Testing connection to profile "${targetId}" remote server...`);
            const res = await gitProfileManager.testProfileConnection(targetId);
            if (res.ok) {
              this.appendLine('success', `✓ ${res.message}${res.versionOrUser ? `\n  ↳ ${res.versionOrUser}` : ''}`);
            } else {
              this.appendLine('error', `✗ Connection failed: ${res.message}`);
            }
          } else if (action === 'add') {
            // git profile add <id> <name> <provider> <serverUrl> <username> <authorEmail> [authorName]
            if (args.length < 7) {
              this.appendLine('error', 'usage: git profile add <id> <name> <provider> <serverUrl> <username> <authorEmail> [authorName]');
              return;
            }
            const [_, __, id, name, provider, serverUrl, username, authorEmail, ...authorRest] = args;
            const authorName = authorRest.join(' ') || username;
            const newProf = gitProfileManager.addProfile({
              id,
              name,
              provider: provider as any,
              serverUrl,
              username,
              authorEmail,
              authorName,
              isDefault: false,
            });
            this.appendLine('success', `✓ Added Git profile "${newProf.name}" [${newProf.id}]. Type "git profile use ${newProf.id}" to activate.`);
          } else {
            this.appendLine('info', 'Git Profile Commands:\n  git profile list\n  git profile use <id>\n  git profile test [id]\n  git profile add <id> <name> <provider> <serverUrl> <username> <email> [authorName]');
          }
          break;
        }

        // 2. Workspace Repository Commands: git repo [list|add|switch|rm]
        if (sub === 'repo' || sub === 'repos') {
          const action = (args[1] || 'list').toLowerCase();
          if (action === 'list') {
            const repos = gitProfileManager.getRepositoriesForWorkspace();
            const activeRepo = gitProfileManager.getActiveRepository();
            if (repos.length === 0) {
              this.appendLine('info', 'No repositories registered in this workspace yet. Type "git clone <url>" or "git repo add <path>" to add one.');
            } else {
              this.appendLine(
                'info',
                `Workspace Repositories (${repos.length}):\n` +
                  repos
                    .map((r) => {
                      const isActive = activeRepo && activeRepo.id === r.id;
                      const mark = isActive ? ' [*ACTIVE]' : '          ';
                      const prof = gitProfileManager.getProfile(r.profileId);
                      return `  ${mark} 📦 ${r.name} (branch: ${r.currentBranch})\n` +
                             `         Path: ${r.localPath}\n` +
                             `         Remote: ${r.remoteUrl || 'local only'} | Profile: ${prof ? prof.name : r.profileId}`;
                    })
                    .join('\n\n')
              );
            }
          } else if (action === 'add') {
            const localPath = args[2];
            const name = args[3] || localPath?.split(/[\/\\]/).filter(Boolean).pop() || 'repo';
            if (!localPath) {
              this.appendLine('error', 'usage: git repo add <local_path> [name] [--profile=<id>]');
              return;
            }
            const profFlag = args.find((a) => a.startsWith('--profile='));
            const profileId = profFlag ? profFlag.split('=')[1] : gitProfileManager.getActiveProfile().id;
            const newRepo = gitProfileManager.addRepository({
              name,
              localPath,
              remoteUrl: '',
              profileId,
              workspaceId: '',
              currentBranch: 'main',
              lastSyncedAt: new Date().toISOString(),
            });
            this.appendLine('success', `✓ Added repository "${newRepo.name}" at ${newRepo.localPath} [Profile: ${profileId}] to workspace.`);
          } else if (action === 'switch' || action === 'use') {
            const target = args[2];
            const repos = gitProfileManager.getRepositories();
            const found = repos.find((r) => r.id === target || r.name.toLowerCase() === target.toLowerCase());
            if (!found) {
              this.appendLine('error', `Repository "${target}" not found. Type "git repo list" to view registered repositories.`);
              return;
            }
            gitProfileManager.setActiveRepository(found.id);
            this.appendLine('success', `✓ Active workspace repository set to: ${found.name} (${found.localPath})`);
          } else if (action === 'rm' || action === 'remove') {
            const target = args[2];
            const repos = gitProfileManager.getRepositories();
            const found = repos.find((r) => r.id === target || r.name.toLowerCase() === target.toLowerCase());
            if (found && gitProfileManager.removeRepository(found.id)) {
              this.appendLine('success', `✓ Removed repository "${found.name}" from workspace tracking.`);
            } else {
              this.appendLine('error', `Repository "${target}" not found.`);
            }
          } else {
            this.appendLine('info', 'Git Repo Commands:\n  git repo list\n  git repo add <path> [name]\n  git repo switch <name_or_id>\n  git repo rm <name_or_id>');
          }
          break;
        }

        // 3. First-Class Host Git Executable: status, clone, pull, push, log, diff, commit, checkout, etc.
        const activeProf = gitProfileManager.getActiveProfile();
        const activeRepo = gitProfileManager.getActiveRepository();
        const targetDirDesc = activeRepo ? activeRepo.name : 'cwd';

        this.appendLine('info', `[git @ ${targetDirDesc} | Profile: ${activeProf.name} (${activeProf.authorEmail})]`);

        try {
          const res = await gitProfileManager.executeGit(args);
          if (res.stdout) {
            this.appendLine('output', res.stdout.trim());
          }
          if (res.stderr) {
            // Many git commands (clone, pull, fetch) print normal progress to stderr
            this.appendLine(res.success ? 'output' : 'error', res.stderr.trim());
          }
          if (res.success && !res.stdout && !res.stderr) {
            this.appendLine('success', `git ${args[0]} completed successfully.`);
          }
        } catch (e: any) {
          // If native git executable fails or fallback to code-studio mock is needed
          this.appendLine('error', `Git execution failed: ${e.message || String(e)}`);
          if (sub === 'status') {
            const files = codeStudio.getFiles();
            const modified = files.filter((f) => f.isModified).map((f) => f.filename);
            this.appendLine('info', `[Fallback Studio Status] Branch: ${codeStudio.getGitState().currentBranch}, Modified: [${modified.join(', ') || 'clean'}]`);
          }
        }
        break;
      }

      case 'pki': {
        const certs = trustManager.getCertificates();
        this.appendLine(
          'info',
          `Sovereign Certificates (${certs.length}):\n` +
            certs.map((c) => `  🛡️ ${c.subject} [${c.deliveryMethod}] - Expires: ${c.validTo}`).join('\n')
        );
        break;
      }

      // ── Sovereign Nebula Mesh Commands ──
      case 'nebula': {
        const sub = (args[0] || 'status').toLowerCase();

        if (sub === 'version') {
          try {
            const ver = await nebulaOverlayClient.getVersion();
            this.appendLine('info', `[Nebula Substrate] ${ver}`);
          } catch (e: any) {
            this.appendLine('error', `Nebula version check failed: ${e.message || String(e)}`);
          }
        } else if (sub === 'genkey' || sub === 'keygen') {
          this.appendLine('info', 'Generating sovereign Nebula X25519 keypair via compiled Go engine...');
          try {
            const kp = await nebulaOverlayClient.generateKeypair();
            this.appendLine('success', `Public Key:\n${kp.public_key.trim()}\n\nPrivate Key:\n${kp.private_key.trim()}\n(Saved to browser secure key store)`);
          } catch (e: any) {
            this.appendLine('error', `Keypair generation failed: ${e.message || String(e)}`);
          }
        } else if (sub === 'status') {
          try {
            const st = await nebulaOverlayClient.fetchStatus();
            const stateIcon = st.state === 'CONNECTED' ? '🟢' : (st.state === 'CONNECTING' ? '🟡' : (st.state === 'ERROR' ? '🔴' : '⚪'));
            const lines = [
              `[Nebula Overlay Mesh] ${stateIcon} State: ${st.state}`,
              `  Network: ${st.network_name || 'Not configured'}`,
              `  Overlay IP: ${st.overlay_ip || 'None'}`,
              `  Node Name: ${st.node_name || 'Anonymous'}`,
              `  Groups: [${st.groups?.join(', ') || 'none'}]`,
              `  Uptime: ${st.uptime_sec}s | Connected Peers: ${st.peer_count}`,
              `  Traffic: Tx: ${(st.tx_bytes / 1024).toFixed(1)} KB | Rx: ${(st.rx_bytes / 1024).toFixed(1)} KB`,
            ];
            if (st.error_message) {
              lines.push(`  Error: ${st.error_message}`);
            }
            this.appendLine('info', lines.join('\n'));
          } catch (e: any) {
            this.appendLine('error', `Status check failed: ${e.message || String(e)}`);
          }
        } else if (sub === 'peers') {
          try {
            const peers = await nebulaOverlayClient.listPeers();
            if (peers.length === 0) {
              this.appendLine('info', 'No active Nebula peers reported by controller.');
            } else {
              const formatted = peers.map((p) =>
                `  🌐 ${p.overlay_ip} -> ${p.remote_addr} (${p.direct_punch ? 'NAT Punched' : 'Relayed'}) | Latency: ${p.latency_ms}ms | Name: ${p.cert_name} [${p.cert_groups.join(', ')}]`
              ).join('\n');
              this.appendLine('info', `Nebula Overlay Peers (${peers.length}):\n${formatted}`);
            }
          } catch (e: any) {
            this.appendLine('error', `List peers failed: ${e.message || String(e)}`);
          }
        } else if (sub === 'start') {
          const cfg = nebulaOverlayClient.loadSavedConfig();
          if (!cfg || !cfg.ca_cert_pem || !cfg.node_cert_pem) {
            this.appendLine('error', 'No valid saved Nebula configuration found. Open "mesh://nebula" to configure certificates.');
            break;
          }
          this.appendLine('info', `Starting Nebula overlay mesh '${cfg.network_name}'...`);
          try {
            const res = await nebulaOverlayClient.startOverlay(cfg);
            this.appendLine('success', res);
          } catch (e: any) {
            this.appendLine('error', `Failed to start Nebula overlay: ${e.message || String(e)}`);
          }
        } else if (sub === 'stop') {
          this.appendLine('info', 'Stopping Nebula overlay mesh...');
          try {
            const res = await nebulaOverlayClient.stopOverlay();
            this.appendLine('info', res);
          } catch (e: any) {
            this.appendLine('error', `Failed to stop Nebula overlay: ${e.message || String(e)}`);
          }
        } else if (sub === 'commander' || sub === 'cdr') {
          const action = (args[1] || 'status').toLowerCase();
          const target = args[2];

          if (action === 'status') {
            const prof = nebulaCommander.getProfile();
            this.appendLine('info', `[Nebula Commander Profile]\n  Server URL: ${prof.serverUrl}\n  Enrolled Node: ${prof.nodeId || 'None'} (${prof.hostname || 'None'})\n  Device Token: ${prof.deviceToken ? '••••••••' + prof.deviceToken.slice(-6) : 'None'}\n  Last Heartbeat: ${prof.lastHeartbeat || 'Never'}`);
          } else if (action === 'test' || action === 'probe') {
            const url = target || nebulaCommander.getProfile().serverUrl;
            this.appendLine('info', `Probing Nebula Commander at ${url}...`);
            try {
              const res = await nebulaCommander.checkHealth(url);
              this.appendLine('success', `Commander reachable! Status: ${res.status} | Version: ${res.version || 'v0.4.x'}`);
            } catch (e: any) {
              this.appendLine('error', `Probe failed: ${e.message || String(e)}`);
            }
          } else if (action === 'enroll') {
            const code = target;
            if (!code) {
              this.appendLine('error', 'Usage: nebula commander enroll <one-time-code> [server-url]');
              break;
            }
            const sUrl = args[3] || nebulaCommander.getProfile().serverUrl;
            this.appendLine('info', `Redeeming enrollment code with Commander (${sUrl})...`);
            try {
              const enroll = await nebulaCommander.enrollDevice(code, sUrl);
              const yaml = await nebulaCommander.fetchDeviceConfig(sUrl, enroll.device_token);
              await nebulaCommander.applyCommanderConfigAndStart(yaml, undefined, enroll.hostname);
              await nebulaCommander.sendHeartbeat(sUrl, enroll.node_id, enroll.device_token);
              this.appendLine('success', `Enrolled as "${enroll.hostname}" (Node #${enroll.node_id})! Overlay mesh connected.`);
            } catch (e: any) {
              this.appendLine('error', `Enrollment failed: ${e.message || String(e)}`);
            }
          } else if (action === 'heartbeat' || action === 'ping') {
            this.appendLine('info', 'Sending heartbeat to Commander...');
            const res = await nebulaCommander.sendHeartbeat();
            if (res.ok) {
              this.appendLine('success', `Heartbeat acknowledged at ${res.last_seen || new Date().toISOString()}`);
            } else {
              this.appendLine('error', 'Heartbeat failed. Verify device is enrolled and server is reachable.');
            }
          } else if (action === 'networks') {
            try {
              const nets = await nebulaCommander.listNetworks();
              const lines = nets.map(n => `  🌐 ${n.name} (ID: ${n.id}) - CIDR: ${n.subnet_cidr}`);
              this.appendLine('info', `Commander Networks (${nets.length}):\n${lines.join('\n')}`);
            } catch (e: any) {
              this.appendLine('error', `List networks failed: ${e.message || String(e)}`);
            }
          } else {
            this.appendLine('info', 'Nebula Commander Commands:\n  nebula commander status\n  nebula commander test [url]\n  nebula commander enroll <code> [url]\n  nebula commander heartbeat\n  nebula commander networks');
          }
        } else {
          this.appendLine('info', 'Nebula Mesh Commands:\n  nebula status\n  nebula version\n  nebula genkey\n  nebula peers\n  nebula commander [status|test|enroll|heartbeat|networks]\n  nebula start\n  nebula stop\n  Tip: Open "mesh://nebula" for full UI view.');
        }
        break;
      }

      case 'clear':
        this.clear();
        break;

      case 'help':
        this.appendLine(
          'info',
          `Available Sovereign CLI Commands:
  • DOM-FS:
      ls [path]                - List elements & virtual files in DOM directory
      cd <path>                - Change working DOM directory (e.g. cd body, cd #app, cd ..)
      pwd                      - Print current DOM filesystem path
      cat <file>               - Display virtual file (attributes.json, innerText.txt, computedStyles.css)
      touch / mkdir <tag>      - Append child element to current DOM directory
      rm <path>                - Delete element from DOM
      query / $ <selector>     - QuerySelectorAll across DOM tree
      highlight [path]         - Visually highlight element on screen

  • Native JavaScript Runtime:
      js / eval <code>         - Execute ECMAScript with top-level await & mesh namespace

  • Package Manager (mpm / pkg):
      pkg list                 - List installed WASM and ESM packages
      pkg install <name>       - Install package from sovereign registry
      pkg uninstall <name>     - Remove installed package
      pkg search <query>       - Search package registry

  • WASM Build Runtime:
      wasm status              - Inspect active compiled WASM module
      wasm run <func> [args]   - Execute exported WebAssembly function
      wasm disasm              - Disassemble module bytecode hex dump

  • Sovereign Git (First-Class Host Executable & Multi-Profile):
      git <status|log|clone|commit|push|pull|diff|branch|checkout>
      git profile list         - Show configured Forgejo & GitHub profiles
      git profile use <id>     - Switch active Git profile
      git profile test [id]    - Probe connection & auth to remote instance
      git profile add ...      - Register new Forgejo / GitHub / GitLab profile
      git repo list            - List workspace repositories
      git repo add <path>      - Register local repo to current workspace
      git repo switch <name>   - Switch active workspace repo

  • Sovereign Nebula Overlay Mesh (Compiled Go Client):
      nebula status            - Live overlay state, IP, uptime & traffic
      nebula genkey            - Generate X25519 keypair via Go engine
      nebula peers             - List peer routing table & NAT punches
      nebula start / stop      - Start/stop encrypted mesh daemon
      nebula version           - View compiled client version

  • Sovereign PKI & System:
      pki list                 - Inspect trusted root CAs and peer certificates
      clear, help, whoami, date`
        );
        break;

      case 'whoami':
        this.appendLine('output', 'captain@hal-fm (Sovereign Operator)');
        break;

      case 'date':
        this.appendLine('output', new Date().toISOString());
        break;

      default:
        this.appendLine('error', `Command not found: "${cmd}". Type "help" for sovereign manual.`);
        break;
    }
  }

  private printBanner(): void {
    this.appendLine(
      'info',
      `╔══════════════════════════════════════════════════════════════════════╗
║  Mesh Sovereign Terminal — DOM-FS, Native JS & WASM Engine          ║
║  Treating the DOM as a hierarchical filesystem under HAL-fm.         ║
║  Type "help" for sovereign manual or "ls" to inspect active DOM.     ║
╚══════════════════════════════════════════════════════════════════════╝`
    );
  }
}

export const sovereignTerminal = new SovereignTerminalEngine();
