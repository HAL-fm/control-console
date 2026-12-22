/**
 * `mesh://ledger` — Diverge's provenance ledger, as the keeper's own tool
 * verifies it.
 *
 * Offline verification only: the chain, the signatures and the standings come
 * from `diverge-ledger verify`, so what this surface shows is a verdict, not a
 * rendering of whatever the ledger file says about itself.
 */

import { LedgerEdge, LedgerState, ledgerState, shortHash } from './ledger-service';

const INK = 'var(--fg, #e6e8ec)';
const MUTE = 'var(--muted, #8b93a1)';
const LINE = 'rgba(128, 140, 160, 0.22)';
const OK = '#3ddc84';
const BAD = '#ff6b6b';

function cell(text: string, opts: { mono?: boolean; muted?: boolean; title?: string } = {}): HTMLTableCellElement {
  const td = document.createElement('td');
  td.textContent = text;
  td.style.padding = '6px 10px';
  td.style.borderBottom = `1px solid ${LINE}`;
  td.style.whiteSpace = 'nowrap';
  if (opts.mono) td.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  if (opts.muted) td.style.color = MUTE;
  if (opts.title) td.title = opts.title;
  return td;
}

function head(text: string): HTMLTableCellElement {
  const th = document.createElement('th');
  th.textContent = text;
  th.style.textAlign = 'left';
  th.style.padding = '6px 10px';
  th.style.fontSize = '11px';
  th.style.letterSpacing = '0.08em';
  th.style.textTransform = 'uppercase';
  th.style.color = MUTE;
  th.style.borderBottom = `1px solid ${LINE}`;
  return th;
}

function pill(text: string, good: boolean): HTMLSpanElement {
  const span = document.createElement('span');
  span.textContent = text;
  span.style.fontSize = '11px';
  span.style.padding = '1px 7px';
  span.style.borderRadius = '999px';
  span.style.border = `1px solid ${good ? OK : BAD}`;
  span.style.color = good ? OK : BAD;
  return span;
}

function fact(label: string, value: string, title?: string): HTMLElement {
  const row = document.createElement('div');
  row.style.display = 'flex';
  row.style.gap = '10px';
  row.style.fontSize = '12px';
  row.style.marginBottom = '3px';
  const l = document.createElement('span');
  l.textContent = label;
  l.style.color = MUTE;
  l.style.minWidth = '96px';
  const v = document.createElement('span');
  v.textContent = value;
  v.style.color = INK;
  v.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  v.style.wordBreak = 'break-all';
  if (title) v.title = title;
  row.appendChild(l);
  row.appendChild(v);
  return row;
}

export function renderLedgerView(): HTMLElement {
  const root = document.createElement('div');
  root.style.padding = '26px 30px 40px';
  root.style.overflowY = 'auto';
  root.style.height = '100%';
  root.style.boxSizing = 'border-box';

  const title = document.createElement('h1');
  title.textContent = 'Provenance Ledger';
  title.style.fontSize = '19px';
  title.style.fontWeight = '600';
  title.style.margin = '0 0 4px';
  title.style.color = INK;

  const subtitle = document.createElement('p');
  subtitle.textContent =
    'Diverge’s ledger, verified offline by its own keeper: the chain, the signatures and every edge’s standing.';
  subtitle.style.fontSize = '12px';
  subtitle.style.color = MUTE;
  subtitle.style.margin = '0 0 14px';

  const status = document.createElement('div');
  status.textContent = 'verifying the ledger…';
  status.style.fontSize = '12px';
  status.style.color = MUTE;
  status.style.marginBottom = '14px';

  const refresh = document.createElement('button');
  refresh.textContent = 'Verify again';
  refresh.style.fontSize = '12px';
  refresh.style.padding = '4px 12px';
  refresh.style.marginBottom = '18px';
  refresh.style.borderRadius = '6px';
  refresh.style.border = `1px solid ${LINE}`;
  refresh.style.background = 'transparent';
  refresh.style.color = INK;
  refresh.style.cursor = 'pointer';

  const body = document.createElement('div');

  root.appendChild(title);
  root.appendChild(subtitle);
  root.appendChild(status);
  root.appendChild(refresh);
  root.appendChild(body);

  const render = (state: LedgerState) => {
    body.innerHTML = '';

    if (state.error || !state.report) {
      status.textContent = state.error ?? 'no ledger to show';
      status.style.color = BAD;
      if (state.ledger) body.appendChild(fact('ledger', state.ledger));
      return;
    }

    const report = state.report;
    status.textContent = report.verified
      ? `verified · ${report.records} records · ${report.edges.length} edges · head ${shortHash(report.head)}`
      : 'the ledger did NOT verify';
    status.style.color = report.verified ? MUTE : BAD;

    const banner = document.createElement('div');
    banner.style.marginBottom = '16px';
    banner.appendChild(pill(report.verified ? 'verified' : 'broken chain or signature', report.verified));
    body.appendChild(banner);

    const facts = document.createElement('div');
    facts.style.marginBottom = '20px';
    facts.appendChild(fact('ledger', report.ledger));
    facts.appendChild(fact('records', String(report.records)));
    facts.appendChild(fact('head', report.head, report.head));
    facts.appendChild(fact('key id', report.key_id));
    facts.appendChild(
      fact('key trusted', report.trusted_key_checked ? 'yes — the key you published' : 'not checked', report.public_key),
    );
    facts.appendChild(fact('listings', String(report.listings)));
    body.appendChild(facts);

    const wrap = document.createElement('div');
    wrap.style.overflowX = 'auto';
    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '13px';
    table.style.color = INK;

    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    ['Edge', 'Standing', 'Live', 'Count', 'Record'].forEach((c) => hr.appendChild(head(c)));
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');

    if (report.edges.length === 0) {
      const tr = document.createElement('tr');
      const td = cell('the ledger holds no edges yet', { muted: true });
      td.colSpan = 5;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }

    report.edges.forEach((edge: LedgerEdge) => {
      const tr = document.createElement('tr');
      tr.appendChild(cell(String(edge.edge), { mono: true }));
      tr.appendChild(cell(edge.standing, { muted: true }));
      const live = cell('');
      live.appendChild(pill(edge.live ? 'live' : 'closed', edge.live));
      tr.appendChild(live);
      tr.appendChild(cell(String(edge.count), { muted: true }));
      tr.appendChild(cell(shortHash(edge.record), { mono: true, muted: true, title: edge.record }));
      tbody.appendChild(tr);
    });

    table.appendChild(thead);
    table.appendChild(tbody);
    wrap.appendChild(table);
    body.appendChild(wrap);

    if (report.warnings.length > 0) {
      const warnings = document.createElement('div');
      warnings.style.marginTop = '16px';
      warnings.style.fontSize = '12px';
      warnings.style.color = BAD;
      report.warnings.forEach((w) => {
        const line = document.createElement('div');
        line.textContent = `warning: ${w}`;
        warnings.appendChild(line);
      });
      body.appendChild(warnings);
    }
  };

  const load = async () => {
    refresh.disabled = true;
    status.textContent = 'verifying the ledger…';
    status.style.color = MUTE;
    try {
      render(await ledgerState());
    } catch (error) {
      status.textContent = `could not verify: ${error instanceof Error ? error.message : String(error)}`;
      status.style.color = BAD;
    } finally {
      refresh.disabled = false;
    }
  };

  refresh.addEventListener('click', () => {
    void load();
  });
  void load();

  return root;
}
