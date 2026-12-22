/**
 * Read-only window onto a Diverge daemon.
 *
 * Every call goes out through the `diverge_exec` Rust command, which refuses
 * anything but `diverge run <read subcommand>`: the console renders remote
 * pages, so this bridge must not become a general shell. The daemon is the
 * source of truth; this module holds no state, writes nothing, and carries no
 * credential.
 */

interface TauriGlobal {
  core: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> };
}

export interface DivergeExecResult {
  exit_code: number;
  stdout: string;
  stderr: string;
  success: boolean;
}

export interface AgentRecord {
  name: string;
  deployed: boolean;
  logs_index?: number;
  template?: string;
  image?: string;
  [key: string]: unknown;
}

export interface TemplateRecord {
  id: string;
  created?: string;
  image?: { digest?: string; references?: Array<{ registry: string; name: string }> };
  [key: string]: unknown;
}

export interface ProviderRecord {
  identity?: { subject?: string };
  status?: { type?: string; version?: string };
  [key: string]: unknown;
}

export interface ImageRecord {
  digest: string;
  bytes: number;
  created?: string;
  provider?: { subject?: string };
  references?: Array<{ registry: string; name: string }>;
  [key: string]: unknown;
}

function tauri(): TauriGlobal | undefined {
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
}

async function run(args: string[]): Promise<DivergeExecResult> {
  const api = tauri();
  if (!api) {
    throw new Error('Not inside the desktop shell: window.__TAURI__ is absent.');
  }
  const res = (await api.core.invoke('diverge_exec', { args })) as DivergeExecResult;
  if (!res.success) {
    const said = (res.stderr || res.stdout || `diverge exited ${res.exit_code}`).trim();
    throw new Error(said.split('\n').slice(-3).join(' '));
  }
  return res;
}

/** `diverge run … list` answers one JSON record per line, each under `added`. */
function records<T>(stdout: string): T[] {
  const out: T[] = [];
  for (const line of stdout.split('\n')) {
    const text = line.trim();
    if (!text.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(text) as { added?: T };
      if (parsed.added) out.push(parsed.added);
    } catch {
      // Not a record: a schema hint or a warning the CLI wrote.
    }
  }
  return out;
}

export async function daemonVersion(): Promise<string> {
  const res = await run(['run', 'info']);
  const last = res.stdout.trim().split('\n').pop() ?? '{}';
  try {
    const parsed = JSON.parse(last) as { info?: { version?: string } };
    return parsed.info?.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function agents(): Promise<AgentRecord[]> {
  return records<AgentRecord>((await run(['run', 'agents', 'list'])).stdout);
}

export async function agentTemplates(): Promise<TemplateRecord[]> {
  return records<TemplateRecord>(
    (await run(['run', 'agents', 'templates', 'list', '{"arguments":false}'])).stdout,
  );
}

export async function toolTemplates(): Promise<TemplateRecord[]> {
  return records<TemplateRecord>(
    (await run(['run', 'tools', 'templates', 'list', '{"arguments":false}'])).stdout,
  );
}

export async function images(): Promise<ImageRecord[]> {
  return records<ImageRecord>((await run(['run', 'images', 'list'])).stdout);
}

export async function providers(): Promise<ProviderRecord[]> {
  return records<ProviderRecord>((await run(['run', 'providers', 'list'])).stdout);
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, power);
  return `${value.toFixed(power === 0 ? 0 : 1)} ${units[power]}`;
}

/** `sha256:abcd…` shortened for a table cell; the full digest stays in the title. */
export function shortDigest(digest?: string): string {
  if (!digest) return '—';
  const bare = digest.startsWith('sha256:') ? digest.slice(7) : digest;
  return bare.slice(0, 12);
}
