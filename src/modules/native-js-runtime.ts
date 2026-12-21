/**
 * Native JavaScript Runtime & Console Substrate for Mesh Browser.
 * Executes ECMAScript 2026 scripts with direct access to DOM-FS,
 * Package Manager, WASM Compiler, and HAL-fm Ledger.
 */

import { domFS } from './dom-fs';
import { packageManager } from './package-manager';
import { trustManager } from './trust-manager';
import { ledger } from './provenance-ledger';

export interface JsExecutionResult {
  code: string;
  success: boolean;
  returnValue: unknown;
  logs: { level: 'log' | 'info' | 'warn' | 'error'; message: string }[];
  durationMs: number;
  timestamp: string;
  error?: string;
}

export interface RuntimeSnippet {
  id: string;
  name: string;
  category: string;
  description: string;
  code: string;
}

export const RUNTIME_SNIPPETS: RuntimeSnippet[] = [
  {
    id: 'snip-domfs-inspect',
    name: 'DOM-FS Hierarchy Audit',
    category: 'DOM-FS',
    description: 'Traverses root DOM directories and lists virtual files and attributes.',
    code: `// Inspect current DOM-FS root directory
const listing = mesh.dom.listDirectory('/');
console.log("DOM-FS Root:", listing.currentPath);
console.log("Child Directories (" + listing.directories.length + "):", listing.directories.map(d => d.name));
console.log("Virtual Files:", listing.files.map(f => f.name + " (" + f.size + " bytes)"));
return listing;`,
  },
  {
    id: 'snip-extract-interactive',
    name: 'Extract Interactive Elements',
    category: 'DOM',
    description: 'Finds all buttons, inputs, links, and forms on the page with their coordinates.',
    code: `// Query interactive controls via mesh.dom
const buttons = $$('button');
const inputs = $$('input');
const links = $$('a');

console.log(\`Found \${buttons.length} buttons, \${inputs.length} inputs, \${links.length} links.\`);
return {
  buttons: Array.from(buttons).map(b => ({ text: b.textContent?.trim(), id: b.id, class: b.className })),
  inputs: Array.from(inputs).map(i => ({ type: i.type, id: i.id, placeholder: i.placeholder })),
  links: Array.from(links).map(a => ({ href: a.href, text: a.textContent?.trim() }))
};`,
  },
  {
    id: 'snip-crypto-hash',
    name: 'Ed25519 Provenance Ledger Pulse',
    category: 'Provenance',
    description: 'Generates a cryptographic attestation of active DOM state into HAL-fm ledger.',
    code: `// Ledger pulse recording active DOM state
const title = document.title;
const url = window.location.href;
const now = new Date().toISOString();

mesh.ledger.record({
  type: 'org.halfm.runtime.telemetry.pulse',
  resource: url,
  action: 'dom_telemetry_snapshot',
  participant: 'human',
  participantId: 'local-user',
  consentBasis: 'explicit_user_action',
  metadata: { title, domNodesCount: document.querySelectorAll('*').length }
});

console.log(\`Recorded telemetry snapshot at \${now} for \${title}\`);
return { status: "ATTESTED", timestamp: now };`,
  },
  {
    id: 'snip-perf-bench',
    name: 'JS Engine Performance Benchmark',
    category: 'Benchmark',
    description: 'Computes 1,000,000 float calculations and records elapsed execution time.',
    code: `// Native JS Float Crunch Benchmark
const start = performance.now();
let acc = 0.0;
for (let i = 0; i < 1_000_000; i++) {
  acc += Math.sin(i) * Math.cos(i);
}
const elapsed = (performance.now() - start).toFixed(2);
console.log(\`Computed 1,000,000 trigonometric operations in \${elapsed}ms.\`);
return { iterations: 1000000, elapsedMs: parseFloat(elapsed), accumulator: acc };`,
  },
];

class NativeJsRuntime {
  private history: string[] = [];
  private results: JsExecutionResult[] = [];
  private listeners: Array<() => void> = [];

  constructor() {
    this.exposeGlobalMesh();
  }

  public exposeGlobalMesh(): void {
    const meshNamespace = {
      dom: domFS,
      pkg: packageManager,
      trust: trustManager,
      ledger,
      version: '0.1.0-sovereign',
    };

    (window as unknown as Record<string, unknown>)['mesh'] = meshNamespace;
    (window as unknown as Record<string, unknown>)['$'] = (s: string) => document.querySelector(s);
    (window as unknown as Record<string, unknown>)['$$'] = (s: string) => document.querySelectorAll(s);
  }

  public async execute(code: string): Promise<JsExecutionResult> {
    const trimmed = code.trim();
    if (!trimmed) {
      throw new Error('Empty script cannot be executed');
    }

    this.history.push(trimmed);
    const logs: { level: 'log' | 'info' | 'warn' | 'error'; message: string }[] = [];

    // Intercept console for this execution
    const origLog = console.log;
    const origInfo = console.info;
    const origWarn = console.warn;
    const origError = console.error;

    console.log = (...args: unknown[]) => {
      logs.push({ level: 'log', message: args.map(this.formatArg).join(' ') });
      origLog(...args);
    };
    console.info = (...args: unknown[]) => {
      logs.push({ level: 'info', message: args.map(this.formatArg).join(' ') });
      origInfo(...args);
    };
    console.warn = (...args: unknown[]) => {
      logs.push({ level: 'warn', message: args.map(this.formatArg).join(' ') });
      origWarn(...args);
    };
    console.error = (...args: unknown[]) => {
      logs.push({ level: 'error', message: args.map(this.formatArg).join(' ') });
      origError(...args);
    };

    const startTime = performance.now();
    let returnValue: unknown;
    let success = true;
    let errorStr: string | undefined;

    try {
      // Async Function Wrapper for top-level await
      const wrapped = `return (async () => {\n${trimmed}\n})();`;
      const fn = new Function('mesh', '$', '$$', wrapped);
      returnValue = await fn(
        (window as unknown as Record<string, unknown>)['mesh'],
        (window as unknown as Record<string, unknown>)['$'],
        (window as unknown as Record<string, unknown>)['$$']
      );
    } catch (err: unknown) {
      success = false;
      errorStr = err instanceof Error ? err.stack || err.message : String(err);
      logs.push({ level: 'error', message: errorStr });
    } finally {
      console.log = origLog;
      console.info = origInfo;
      console.warn = origWarn;
      console.error = origError;
    }

    const durationMs = Math.round((performance.now() - startTime) * 100) / 100;

    const result: JsExecutionResult = {
      code: trimmed,
      success,
      returnValue,
      logs,
      durationMs,
      timestamp: new Date().toLocaleTimeString(),
      error: errorStr,
    };

    this.results.unshift(result);
    this.notify();

    ledger.record({
      type: 'org.halfm.runtime.script.executed',
      resource: 'runtime://javascript/eval',
      action: 'execute_script',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { success, durationMs, lines: trimmed.split('\n').length },
    });

    return result;
  }

  public getHistory(): string[] {
    return [...this.history];
  }

  public getResults(): JsExecutionResult[] {
    return [...this.results];
  }

  public clearResults(): void {
    this.results = [];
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

  private formatArg(arg: unknown): string {
    if (arg === null) return 'null';
    if (arg === undefined) return 'undefined';
    if (typeof arg === 'object') {
      try {
        return JSON.stringify(arg, null, 2);
      } catch {
        return String(arg);
      }
    }
    return String(arg);
  }
}

export const nativeJsRuntime = new NativeJsRuntime();
