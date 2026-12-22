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
