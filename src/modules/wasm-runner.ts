/**
 * Baked WebAssembly (WASM) Module Host & Sandbox.
 * Manages loading, verification, cryptographic digests, and execution of
 * modular WASM binaries (e.g. Matrix crypto, hashing, contract validators).
 */

import { ledger } from './provenance-ledger';

export interface WasmModuleMeta {
  id: string;
  name: string;
  version: string;
  description: string;
  category: 'crypto' | 'mesh-protocol' | 'media' | 'utility';
  digest: string;
}

export interface WasmExecutionResult {
  moduleId: string;
  functionName: string;
  input: unknown;
  output: unknown;
  durationMs: number;
  digest: string;
}

// Built-in demonstration WASM bytecode:
// Valid WebAssembly binary that exports:
// 1. `add(a: i32, b: i32): i32`
// 2. `hash32(seed: i32, value: i32): i32` (FNV-1a 32-bit hash step)
const BUILTIN_WASM_BYTES = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // WASM magic header & version 1
  0x01, 0x07, 0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, // Type section: (i32, i32) -> i32
  0x03, 0x03, 0x02, 0x00, 0x00, // Function section: 2 functions of type 0
  0x07, 0x10, 0x02, // Export section (2 exports: 1 count byte + 6 bytes + 9 bytes = 16 bytes = 0x10)
  0x03, 0x61, 0x64, 0x64, 0x00, 0x00, // "add" -> func 0
  0x06, 0x68, 0x61, 0x73, 0x68, 0x33, 0x32, 0x00, 0x01, // "hash32" -> func 1
  0x0a, 0x17, 0x02, // Code section (2 function bodies)
  // func 0: add(local0, local1) -> local0 + local1
  0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b,
  // func 1: hash32(seed, val) -> (seed ^ val) * 16777619
  0x0d, 0x00, 0x20, 0x00, 0x20, 0x01, 0x73, 0x41, 0x93, 0x85, 0x80, 0x08, 0x6c, 0x0b,
]);

export class WasmHost {
  private modules: Map<string, { meta: WasmModuleMeta; instance: WebAssembly.Instance }> = new Map();

  constructor() {
    this.registerBuiltinModules();
  }

  private async registerBuiltinModules() {
    try {
      const digest = await this.computeDigest(BUILTIN_WASM_BYTES);
      const { instance } = await WebAssembly.instantiate(BUILTIN_WASM_BYTES);

      const meta: WasmModuleMeta = {
        id: 'mesh-hasher-wasm',
        name: 'HAL Mesh Fast Hasher & Crypto Core',
        version: '1.0.0',
        description: 'Compiled WebAssembly core for FNV-1a checksums and atomic state verification.',
        category: 'crypto',
        digest,
      };

      this.modules.set(meta.id, { meta, instance });

      ledger.record({
        type: 'org.halfm.wasm.registered',
        resource: `wasm://${meta.id}`,
        action: 'module_loaded',
        participant: 'wasm_module',
        participantId: meta.id,
        consentBasis: 'system_bootstrap',
        contentDigest: digest,
        metadata: { exports: Object.keys(instance.exports) },
      });
    } catch (err) {
      console.error('Failed to instantiate built-in WASM', err);
    }
  }

  public getAvailableModules(): WasmModuleMeta[] {
    return Array.from(this.modules.values()).map((m) => m.meta);
  }

  public async execute(moduleId: string, funcName: string, ...args: number[]): Promise<WasmExecutionResult> {
    const mod = this.modules.get(moduleId);
    if (!mod) {
      throw new Error(`WASM module "${moduleId}" not found.`);
    }

    const fn = mod.instance.exports[funcName] as (...a: number[]) => number;
    if (typeof fn !== 'function') {
      throw new Error(`Function "${funcName}" not exported by module "${moduleId}".`);
    }

    const t0 = performance.now();
    const result = fn(...args);
    const duration = performance.now() - t0;

    const execution: WasmExecutionResult = {
      moduleId,
      functionName: funcName,
      input: args,
      output: result,
      durationMs: parseFloat(duration.toFixed(3)),
      digest: mod.meta.digest,
    };

    ledger.record({
      type: 'org.halfm.wasm.executed',
      resource: `wasm://${moduleId}#${funcName}`,
      action: 'function_invoked',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      contentDigest: mod.meta.digest,
      metadata: { input: args, result, durationMs: execution.durationMs },
    });

    return execution;
  }

  public async computeDigest(data: Uint8Array): Promise<string> {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data as unknown as BufferSource);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return 'sha256:' + hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export const wasmHost = new WasmHost();
