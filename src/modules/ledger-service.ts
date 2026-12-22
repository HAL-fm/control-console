/**
 * The ledger the console shows is Diverge's, not the console's.
 *
 * `ledger_summary` in Rust picks the newest ledger under `~/.diverge-ledger`,
 * runs `diverge-ledger verify … --json` against the public key beside it, and
 * hands back the report. No path and no key crosses the webview: the command
 * takes no arguments at all.
 */

interface TauriGlobal {
  core: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> };
}

export interface LedgerEdge {
  edge: number;
  standing: string;
  live: boolean;
  count: number;
  record: string;
}

export interface LedgerReport {
  verified: boolean;
  ledger: string;
  records: number;
  key_id: string;
  public_key: string;
  trusted_key_checked: boolean;
  head: string;
  listings: number;
  edges: LedgerEdge[];
  tool_calls: Array<Record<string, unknown>>;
  warnings: string[];
}

interface LedgerSummary {
  exit_code: number;
  stdout: string;
  stderr: string;
  success: boolean;
  ledger: string;
  pubkey: string;
}

export interface LedgerState {
  report?: LedgerReport;
  ledger: string;
  pubkey: string;
  error?: string;
}

function tauri(): TauriGlobal | undefined {
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
}

export async function ledgerState(): Promise<LedgerState> {
  const api = tauri();
  if (!api) {
    return { ledger: '', pubkey: '', error: 'Not inside the desktop shell: window.__TAURI__ is absent.' };
  }

  const summary = (await api.core.invoke('ledger_summary', {})) as LedgerSummary;
  const where = { ledger: summary.ledger, pubkey: summary.pubkey };

  if (!summary.success) {
    const said = (summary.stderr || summary.stdout || `diverge-ledger exited ${summary.exit_code}`).trim();
    return { ...where, error: said.split('\n').slice(-3).join(' ') };
  }

  try {
    return { ...where, report: JSON.parse(summary.stdout) as LedgerReport };
  } catch {
    return { ...where, error: 'diverge-ledger answered something that is not JSON.' };
  }
}

export function shortHash(hash?: string): string {
  if (!hash) return '—';
  const bare = hash.startsWith('sha256:') ? hash.slice(7) : hash;
  return bare.slice(0, 16);
}

export interface ActionInput {
  resource: string;
  action: string;
  participant: 'human' | 'agent' | 'process' | 'wasm_module';
  participantId: string;
  consentBasis: 'explicit_user_action' | 'delegated_policy' | 'system_bootstrap' | 'revoked';
  contentDigest?: string;
  metadata?: Record<string, unknown>;
}

interface LedgerAppend {
  exit_code: number;
  stdout: string;
  stderr: string;
  success: boolean;
}

/**
 * Sign one action into Diverge's ledger. The ledger and its key are resolved in
 * Rust from `~/.diverge-ledger`; nothing about where they live crosses over.
 */
export async function appendAction(input: ActionInput): Promise<{ ok: boolean; said: string }> {
  const api = tauri();
  if (!api) {
    return { ok: false, said: 'Not inside the desktop shell: window.__TAURI__ is absent.' };
  }

  const metadata = input.metadata || input.contentDigest
    ? JSON.stringify({
        ...(input.metadata ?? {}),
        ...(input.contentDigest ? { contentDigest: input.contentDigest } : {}),
      })
    : undefined;

  try {
    const result = (await api.core.invoke('ledger_append', {
      resource: input.resource,
      action: input.action,
      participant: input.participant,
      participantId: input.participantId,
      consent: input.consentBasis,
      metadata,
    })) as LedgerAppend;

    if (!result.success) {
      const said = (result.stderr || result.stdout || `diverge-ledger exited ${result.exit_code}`).trim();
      return { ok: false, said: said.split('\n').slice(-2).join(' ') };
    }
    return { ok: true, said: result.stdout.trim() };
  } catch (error) {
    return { ok: false, said: error instanceof Error ? error.message : String(error) };
  }
}
