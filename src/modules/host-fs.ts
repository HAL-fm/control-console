/**
 * Host-FS: Native Local Filesystem Navigator for Mesh Browser.
 * Treats the actual disk filesystem uniformly like DOM-FS with
 * breadcrumbs, directory traversal, file metadata, and live editing.
 */

import { ledger } from './provenance-ledger';

export interface HostFsEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  extension?: string;
}

export interface HostFsListing {
  currentPath: string;
  directories: HostFsEntry[];
  files: HostFsEntry[];
}

// Fallback in-memory tree for browser-only / mock mode
const FALLBACK_TREE: Record<string, { is_dir: boolean; content?: string }> = {
  'src': { is_dir: true },
  'src/main.ts': { is_dir: false, content: '// Mesh Browser Main Orchestrator' },
  'src/styles.css': { is_dir: false, content: '/* Design tokens & shell */' },
  'src/modules': { is_dir: true },
  'src/modules/dom-fs.ts': { is_dir: false, content: '// DOM-as-a-filesystem substrate' },
  'src/modules/host-fs.ts': { is_dir: false, content: '// Host Filesystem module' },
  'src/modules/code-studio.ts': { is_dir: false, content: '// Baked Neovim and Git engine' },
  'src/modules/trust-manager.ts': { is_dir: false, content: '// PKI and OpenBao vault' },
  'src-tauri': { is_dir: true },
  'src-tauri/src': { is_dir: true },
  'src-tauri/src/lib.rs': { is_dir: false, content: '// Native Rust substrate runtime' },
  'src-tauri/Cargo.toml': { is_dir: false, content: '[package]\nname = "mesh-tauri"' },
  'package.json': { is_dir: false, content: '{\n  "name": "mesh-tauri"\n}' },
  'tsconfig.json': { is_dir: false, content: '{\n  "compilerOptions": {}\n}' },
};

export interface HostFsTreeNode {
  entry: HostFsEntry;
  depth: number;
  isExpanded: boolean;
  isLoading?: boolean;
}

class HostFileSystem {
  private currentPath: string = '.';
  private selectedFilePath: string = '';
  private selectedFileContent: string = '';
  private isModified: boolean = false;
  private currentListing: HostFsListing = { currentPath: '.', directories: [], files: [] };
  private dirCache: Map<string, HostFsListing> = new Map();
  private expandedDirs: Set<string> = new Set(['.', 'src']);
  private listeners: Array<() => void> = [];

  constructor() {
    this.currentPath = '.';
    // Initial pre-load of workspace root and src
    this.loadDirectory('.');
    this.loadDirectory('src').catch(() => {});
  }

  public getCurrentPath(): string {
    return this.currentPath;
  }

  public setCurrentPath(path: string): void {
    this.currentPath = path;
    this.loadDirectory(path);
  }

  public getCurrentListing(): HostFsListing {
    return this.currentListing;
  }

  public isDirExpanded(path: string): boolean {
    return this.expandedDirs.has(path);
  }

  public async toggleDirExpanded(path: string): Promise<boolean> {
    if (this.expandedDirs.has(path)) {
      this.expandedDirs.delete(path);
    } else {
      this.expandedDirs.add(path);
      if (!this.dirCache.has(path)) {
        await this.loadDirectory(path);
      }
    }
    this.notify();
    return this.expandedDirs.has(path);
  }

  public getCachedListing(path: string): HostFsListing | undefined {
    return this.dirCache.get(path);
  }

  public async ensureDirectoryLoaded(path: string): Promise<HostFsListing> {
    const cached = this.dirCache.get(path);
    if (cached) return cached;
    return this.loadDirectory(path);
  }

  public async loadDirectory(pathStr = this.currentPath): Promise<HostFsListing> {
    this.currentPath = pathStr;
    const listing = await this.listDirectory(pathStr);
    this.currentListing = listing;
    this.dirCache.set(pathStr, listing);
    this.notify();
    return listing;
  }

  /**
   * Builds a flattened array of tree nodes with depth levels for cascading tree rendering.
   */
  public async getFlattenedTree(): Promise<HostFsTreeNode[]> {
    const nodes: HostFsTreeNode[] = [];

    const traverse = async (dirPath: string, depth: number) => {
      let listing = this.dirCache.get(dirPath);
      if (!listing) {
        listing = await this.listDirectory(dirPath);
        this.dirCache.set(dirPath, listing);
      }

      for (const dir of listing.directories) {
        const isExp = this.expandedDirs.has(dir.path);
        nodes.push({
          entry: dir,
          depth,
          isExpanded: isExp,
        });
        if (isExp) {
          await traverse(dir.path, depth + 1);
        }
      }

      for (const file of listing.files) {
        nodes.push({
          entry: file,
          depth,
          isExpanded: false,
        });
      }
    };

    await traverse('.', 0);
    return nodes;
  }

  public getSelectedFilePath(): string {
    return this.selectedFilePath;
  }

  public getSelectedFileContent(): string {
    return this.selectedFileContent;
  }

  public setSelectedFileContent(content: string): void {
    this.selectedFileContent = content;
    this.isModified = true;
    this.notify();
  }

  public getIsModified(): boolean {
    return this.isModified;
  }

  /**
   * Reads directory entries from actual host disk via Tauri command or fallback.
   */
  public async listDirectory(pathStr = this.currentPath): Promise<HostFsListing> {
    try {
      const tauri = (window as unknown as { __TAURI__?: { core?: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<HostFsEntry[]> } } }).__TAURI__;
      if (tauri && tauri.core) {
        const rawEntries = await tauri.core.invoke('fs_read_dir', { path: pathStr });
        const directories = rawEntries.filter((e) => e.is_dir);
        const files = rawEntries.filter((e) => !e.is_dir);

        return {
          currentPath: pathStr,
          directories,
          files,
        };
      }
    } catch (err) {
      console.warn('Tauri fs_read_dir call fell back to local tree:', err);
    }

    // Browser fallback
    const norm = pathStr.replace(/^[./\\]+/, '').replace(/\/$/, '');
    const prefix = norm ? norm + '/' : '';
    const dirs: HostFsEntry[] = [];
    const files: HostFsEntry[] = [];

    Object.keys(FALLBACK_TREE).forEach((p) => {
      if (norm && !p.startsWith(prefix)) return;
      const rel = norm ? p.slice(prefix.length) : p;
      if (!rel || rel.includes('/')) {
        const topSub = rel.split('/')[0];
        if (topSub && !dirs.some((d) => d.name === topSub)) {
          dirs.push({
            name: topSub,
            path: norm ? `${norm}/${topSub}` : topSub,
            is_dir: true,
            size: 0,
          });
        }
        return;
      }

      const item = FALLBACK_TREE[p];
      if (item.is_dir) {
        dirs.push({ name: rel, path: p, is_dir: true, size: 0 });
      } else {
        files.push({
          name: rel,
          path: p,
          is_dir: false,
          size: (item.content || '').length,
          extension: rel.split('.').pop(),
        });
      }
    });

    return {
      currentPath: pathStr,
      directories: dirs,
      files,
    };
  }

  /**
   * Opens and loads file content from host filesystem.
   */
  public async openFile(filePath: string): Promise<string> {
    this.selectedFilePath = filePath;
    this.isModified = false;

    try {
      const tauri = (window as unknown as { __TAURI__?: { core?: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<string> } } }).__TAURI__;
      if (tauri && tauri.core) {
        const content = await tauri.core.invoke('fs_read_file', { path: filePath });
        this.selectedFileContent = content;
        this.notify();
        return content;
      }
    } catch (err) {
      console.warn('Tauri fs_read_file fell back to local tree:', err);
    }

    const fallback = FALLBACK_TREE[filePath]?.content || `// Content of ${filePath}`;
    this.selectedFileContent = fallback;
    this.notify();
    return fallback;
  }

  /**
   * Saves modified file content back to host disk.
   */
  public async saveSelectedFile(): Promise<boolean> {
    if (!this.selectedFilePath) return false;

    try {
      const tauri = (window as unknown as { __TAURI__?: { core?: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<void> } } }).__TAURI__;
      if (tauri && tauri.core) {
        await tauri.core.invoke('fs_write_file', {
          path: this.selectedFilePath,
          content: this.selectedFileContent,
        });
        this.isModified = false;
        this.notify();

        ledger.record({
          type: 'org.halfm.hostfs.file.written',
          resource: `file://${this.selectedFilePath}`,
          action: 'write_host_file',
          participant: 'human',
          participantId: 'local-user',
          consentBasis: 'explicit_user_action',
          metadata: { path: this.selectedFilePath, byteLength: this.selectedFileContent.length },
        });

        return true;
      }
    } catch (err) {
      console.warn('Tauri fs_write_file fallback:', err);
    }

    if (FALLBACK_TREE[this.selectedFilePath]) {
      FALLBACK_TREE[this.selectedFilePath].content = this.selectedFileContent;
      this.isModified = false;
      this.notify();
      return true;
    }

    return false;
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

export const hostFS = new HostFileSystem();
