/**
 * Package Manager (mpm / pkg) for Mesh Browser.
 * Sovereign package registry & loader for WASM runtimes,
 * ECMAScript ES modules, and browser extensions.
 */

import { ledger } from './provenance-ledger';

export interface MeshPackage {
  name: string;
  version: string;
  type: 'wasm' | 'esm' | 'tool' | 'extension';
  description: string;
  size: string;
  status: 'installed' | 'loading' | 'available';
  cdnUrl?: string;
  exports: string[];
  installedAt?: string;
  author?: string;
  license: string;
}

const STORAGE_KEY = 'mesh_package_manager_v2';

const DEFAULT_PACKAGES: MeshPackage[] = [];

const REGISTRY_CATALOG: MeshPackage[] = [
  {
    name: 'dayjs',
    version: '1.11.10',
    type: 'esm',
    description: 'Fast 2kB alternative to Moment.js with largely compatible API.',
    size: '7 KB',
    status: 'available',
    cdnUrl: 'https://esm.sh/dayjs@1.11.10',
    exports: ['dayjs'],
    license: 'MIT',
  },
  {
    name: 'canvas-confetti',
    version: '1.9.2',
    type: 'esm',
    description: 'Performant particle animation engine for sovereign success indicators.',
    size: '18 KB',
    status: 'available',
    cdnUrl: 'https://esm.sh/canvas-confetti@1.9.2',
    exports: ['confetti', 'create'],
    license: 'ISC',
  },
  {
    name: 'zod',
    version: '3.22.4',
    type: 'esm',
    description: 'TypeScript-first schema declaration and runtime validation library.',
    size: '48 KB',
    status: 'available',
    cdnUrl: 'https://esm.sh/zod@3.22.4',
    exports: ['z', 'infer', 'ZodSchema'],
    license: 'MIT',
  },
];

class PackageManager {
  private installedPackages: MeshPackage[] = [];
  private catalog: MeshPackage[] = [];
  private registryCdn: string = 'https://esm.sh/';
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadState();
  }

  public getRegistryCdn(): string {
    return this.registryCdn;
  }

  public setRegistryCdn(url: string): void {
    this.registryCdn = url.endsWith('/') ? url : `${url}/`;
    this.persist();
    this.notify();
  }

  public getInstalledPackages(): MeshPackage[] {
    return [...this.installedPackages];
  }

  public getCatalogPackages(): MeshPackage[] {
    return [...this.catalog];
  }

  public async installPackage(name: string): Promise<MeshPackage> {
    const existing = this.installedPackages.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      return existing;
    }

    const cleanCdn = this.registryCdn.replace(/\/+$/, '');
    const catalogEntry = this.catalog.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const pkg: MeshPackage = catalogEntry
      ? { ...catalogEntry, status: 'installed', installedAt: new Date().toISOString().split('T')[0] }
      : {
          name,
          version: 'latest',
          type: name.includes('wasm') ? 'wasm' : 'esm',
          description: `Dynamically loaded from ${cleanCdn}/${name}`,
          size: 'Dynamically imported',
          status: 'installed',
          cdnUrl: `${cleanCdn}/${name}`,
          exports: ['default'],
          installedAt: new Date().toISOString().split('T')[0],
          license: 'Dynamic Registry',
        };

    // Attempt ESM load if cdnUrl is present
    if (pkg.cdnUrl && pkg.type === 'esm') {
      try {
        const mod = await import(/* @vite-ignore */ pkg.cdnUrl);
        const modKeys = Object.keys(mod);
        if (modKeys.length > 0) {
          pkg.exports = modKeys.slice(0, 8);
        }
        (window as unknown as Record<string, unknown>)[`__pkg_${pkg.name.replace(/[^a-zA-Z0-9]/g, '_')}`] = mod;
      } catch (err) {
        console.warn(`Dynamic import warning for ${pkg.name}:`, err);
      }
    }

    this.installedPackages.unshift(pkg);
    this.catalog = this.catalog.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.pkg.installed',
      resource: `pkg://${pkg.name}@${pkg.version}`,
      action: 'install_package',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { name: pkg.name, version: pkg.version, type: pkg.type, size: pkg.size },
    });

    return pkg;
  }

  public uninstallPackage(name: string): boolean {
    const idx = this.installedPackages.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    if (idx === -1) return false;

    const removed = this.installedPackages.splice(idx, 1)[0];
    removed.status = 'available';
    delete removed.installedAt;
    this.catalog.push(removed);

    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.pkg.uninstalled',
      resource: `pkg://${removed.name}@${removed.version}`,
      action: 'uninstall_package',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { name: removed.name },
    });

    return true;
  }

  public search(query: string): MeshPackage[] {
    const q = query.toLowerCase().trim();
    if (!q) return [...this.installedPackages, ...this.catalog];

    return [...this.installedPackages, ...this.catalog].filter(
      (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.type.toLowerCase().includes(q)
    );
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
        STORAGE_KEY,
        JSON.stringify({
          installed: this.installedPackages,
          catalog: this.catalog,
          registryCdn: this.registryCdn,
        })
      );
    } catch (e) {
      console.warn('Failed to persist package manager state', e);
    }
  }

  private loadState(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.installed)) this.installedPackages = parsed.installed;
        if (Array.isArray(parsed.catalog)) this.catalog = parsed.catalog;
        if (typeof parsed.registryCdn === 'string') this.registryCdn = parsed.registryCdn;
        return;
      }
    } catch (e) {
      console.warn('Failed to load package manager state', e);
    }

    this.installedPackages = JSON.parse(JSON.stringify(DEFAULT_PACKAGES));
    this.catalog = JSON.parse(JSON.stringify(REGISTRY_CATALOG));
  }
}

export const packageManager = new PackageManager();
