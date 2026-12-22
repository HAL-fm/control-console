/**
 * The factory's own service, `factoryd`, on loopback.
 *
 * Requests go through the native bridge (`mesh_http_request`) rather than
 * `fetch`, so there is no CORS or private-network wall between the webview and
 * a local service. Every call is short: a job is accepted in milliseconds and
 * its progress is read back separately, because these scripts run for minutes.
 */

import { nativeHttpRequest } from './native-bridge';

export const FACTORYD_BASE = 'http://127.0.0.1:8790';

export interface FactoryAgent {
  name: string;
  kind: 'microharness' | 'procedure';
  permutation?: string | null;
  policy?: string | null;
  model?: string | null;
  script?: string | null;
  requires?: string[] | null;
  budget?: Record<string, number> | null;
  digest?: string | null;
  packed: boolean;
  template: boolean;
  image?: { digest?: string; references?: Array<{ registry: string; name: string }> } | null;
}

export interface FactoryJob {
  id: string;
  kind: string;
  params: Record<string, unknown>;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  returncode: number | null;
  started: number | null;
  ended: number | null;
  lines: number;
  error: string | null;
  result?: { template?: string | null };
  argv?: string[];
  output?: string[];
}

export interface HandoffEntry {
  status?: string;
  reason?: string;
  agent?: string;
  steps?: number;
  tool_calls?: number;
  [key: string]: unknown;
}

export interface Receipt {
  name: string;
  bytes: number;
  modified: number;
}

async function call<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const response = await nativeHttpRequest(
    `${FACTORYD_BASE}${path}`,
    method,
    body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body === undefined ? undefined : JSON.stringify(body),
  );

  if (!response.ok) {
    const said = (response.body || response.statusText || `HTTP ${response.status}`).trim();
    let detail = said;
    try {
      const parsed = JSON.parse(said) as { error?: string };
      if (parsed.error) detail = parsed.error;
    } catch {
      // Not JSON: keep what the service said.
    }
    throw new Error(detail.split('\n')[0]);
  }

  return JSON.parse(response.body) as T;
}

export const factoryd = {
  health: () =>
    call<{ ok: boolean; service: string; version: string; root: string; jobs: number; handoff: string }>(
      '/api/health',
    ),

  agents: () => call<{ agents: FactoryAgent[] }>('/api/agents').then((r) => r.agents),

  jobs: () => call<{ jobs: FactoryJob[] }>('/api/jobs').then((r) => r.jobs),

  job: (id: string) => call<{ job: FactoryJob }>(`/api/jobs/${id}`).then((r) => r.job),

  submit: (kind: string, params: Record<string, unknown> = {}) =>
    call<{ id: string; kind: string; argv: string[] }>('/api/jobs', 'POST', { kind, params }),

  cancel: (id: string) => call<{ cancelled: string }>(`/api/jobs/${id}/cancel`, 'POST', {}),

  handoff: () =>
    call<{ path: string; exists: boolean; entries: HandoffEntry[] }>('/api/handoff'),

  receipts: () => call<{ receipts: Receipt[] }>('/api/receipts').then((r) => r.receipts),
};

export function elapsed(job: FactoryJob): string {
  if (!job.started) return '—';
  const end = job.ended ?? Date.now() / 1000;
  const seconds = Math.max(0, end - job.started);
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}
