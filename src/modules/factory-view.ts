/**
 * `mesh://factory` — the microharness factory's window onto the daemon.
 *
 * Reads only: the daemon version, its agents, the agent and tool templates it
 * holds, the images in the Store, and which providers are connected. Nothing
 * here builds, deploys or writes; those arrive as their own surfaces once the
 * read path is trusted.
 */

import {
  AgentRecord,
  ImageRecord,
  ProviderRecord,
  TemplateRecord,
  agentTemplates,
  agents,
  daemonVersion,
  formatBytes,
  images,
  providers,
  shortDigest,
  toolTemplates,
} from './factory-service';
import { renderForgePanel } from './forge-panel';
import { renderVaultCard } from './vault-card';

const INK = 'var(--fg, #e6e8ec)';
const MUTE = 'var(--muted, #8b93a1)';
const LINE = 'rgba(128, 140, 160, 0.22)';
const OK = '#3ddc84';
const OFF = '#8b93a1';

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

function table(columns: string[], rows: HTMLTableCellElement[][]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.style.overflowX = 'auto';
  wrap.style.marginBottom = '22px';
  const t = document.createElement('table');
  t.style.width = '100%';
  t.style.borderCollapse = 'collapse';
  t.style.fontSize = '13px';
  t.style.color = INK;
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  columns.forEach((c) => hr.appendChild(head(c)));
  thead.appendChild(hr);
  const tbody = document.createElement('tbody');
  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = cell('nothing here yet', { muted: true });
    td.colSpan = columns.length;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    r.forEach((c) => tr.appendChild(c));
    tbody.appendChild(tr);
  });
  t.appendChild(thead);
  t.appendChild(tbody);
  wrap.appendChild(t);
  return wrap;
}

function section(title: string, subtitle: string, body: HTMLElement): HTMLElement {
  const s = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = title;
  h.style.fontSize = '15px';
  h.style.fontWeight = '600';
  h.style.margin = '0 0 2px';
  h.style.color = INK;
  const p = document.createElement('p');
  p.textContent = subtitle;
  p.style.margin = '0 0 10px';
  p.style.fontSize = '12px';
  p.style.color = MUTE;
  s.appendChild(h);
  s.appendChild(p);
  s.appendChild(body);
  return s;
}

function pill(text: string, on: boolean): HTMLSpanElement {
  const span = document.createElement('span');
  span.textContent = text;
  span.style.fontSize = '11px';
  span.style.padding = '1px 7px';
  span.style.borderRadius = '999px';
  span.style.border = `1px solid ${on ? OK : LINE}`;
  span.style.color = on ? OK : OFF;
  return span;
}

export function renderFactoryView(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'factory-shell';
  root.style.padding = '26px 30px 40px';
  root.style.overflowY = 'auto';
  root.style.height = '100%';
  root.style.boxSizing = 'border-box';

  const title = document.createElement('h1');
  title.textContent = 'Microharness Factory';
  title.style.fontSize = '19px';
  title.style.fontWeight = '600';
  title.style.margin = '0 0 4px';
  title.style.color = INK;

  const status = document.createElement('div');
  status.textContent = 'reading the daemon…';
  status.style.fontSize = '12px';
  status.style.color = MUTE;
  status.style.marginBottom = '18px';

  const refresh = document.createElement('button');
  refresh.textContent = 'Refresh';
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
  root.appendChild(status);
  root.appendChild(refresh);
  root.appendChild(renderVaultCard());
  root.appendChild(renderForgePanel());
  root.appendChild(body);

  const load = async () => {
    body.innerHTML = '';
    status.textContent = 'reading the daemon…';
    status.style.color = MUTE;
    refresh.disabled = true;
    try {
      const [version, agentList, templateList, toolList, imageList, providerList] = await Promise.all([
        daemonVersion(),
        agents(),
        agentTemplates(),
        toolTemplates(),
        images(),
        providers(),
      ]);

      const connected = providerList.filter((p: ProviderRecord) => p.status?.type === 'connected');
      status.textContent = `daemon ${version} · ${agentList.length} agents · ${templateList.length} templates · ${toolList.length} tool templates · ${imageList.length} image records · ${connected.length}/${providerList.length} providers connected`;
      status.style.color = MUTE;

      body.appendChild(
        section(
          'Agents',
          'What the daemon will run, and what each one is deployed on.',
          table(
            ['Name', 'Deployed', 'Template', 'Image', 'Logs'],
            agentList.map((a: AgentRecord) => [
              cell(a.name, { mono: true }),
              (() => {
                const td = cell('');
                td.appendChild(pill(a.deployed ? 'deployed' : 'not deployed', Boolean(a.deployed)));
                return td;
              })(),
              cell(shortDigest(a.template), { mono: true, muted: true, title: a.template ?? '' }),
              cell(shortDigest(a.image), { mono: true, muted: true, title: a.image ?? '' }),
              cell(typeof a.logs_index === 'number' ? String(a.logs_index) : '—', { muted: true }),
            ]),
          ),
        ),
      );

      body.appendChild(
        section(
          'Agent templates',
          'The per-need builds: image digest, the registry each may be fetched from, and when it was made.',
          table(
            ['Template', 'Image', 'Registry', 'Created'],
            templateList.slice(0, 40).map((t: TemplateRecord) => [
              cell(shortDigest(t.id), { mono: true, title: t.id }),
              cell(shortDigest(t.image?.digest), { mono: true, muted: true, title: t.image?.digest ?? '' }),
              cell(t.image?.references?.[0] ? `${t.image.references[0].registry}/${t.image.references[0].name}` : '—', {
                mono: true,
                muted: true,
              }),
              cell(t.created ? t.created.replace('T', ' ').slice(0, 19) : '—', { muted: true }),
            ]),
          ),
        ),
      );

      body.appendChild(
        section(
          'Tool templates',
          'Tools the daemon holds as templates — the keyring is one of these.',
          table(
            ['Template', 'Image', 'Registry', 'Created'],
            toolList.map((t: TemplateRecord) => [
              cell(shortDigest(t.id), { mono: true, title: t.id }),
              cell(shortDigest(t.image?.digest), { mono: true, muted: true, title: t.image?.digest ?? '' }),
              cell(t.image?.references?.[0] ? `${t.image.references[0].registry}/${t.image.references[0].name}` : '—', {
                mono: true,
                muted: true,
              }),
              cell(t.created ? t.created.replace('T', ' ').slice(0, 19) : '—', { muted: true }),
            ]),
          ),
        ),
      );

      const byDigest = new Map<string, ImageRecord>();
      imageList.forEach((i: ImageRecord) => {
        if (i?.digest && !byDigest.has(i.digest)) byDigest.set(i.digest, i);
      });
      body.appendChild(
        section(
          'Store',
          `Images the provider holds, one row per digest (${imageList.length} records, ${byDigest.size} digests).`,
          table(
            ['Digest', 'Size', 'Created', 'Reference'],
            Array.from(byDigest.values()).map((i: ImageRecord) => [
              cell(shortDigest(i.digest), { mono: true, title: i.digest }),
              cell(formatBytes(i.bytes), { muted: true }),
              cell(i.created ? i.created.replace('T', ' ').slice(0, 19) : '—', { muted: true }),
              cell(i.references?.[0] ? `${i.references[0].registry}/${i.references[0].name}` : '—', {
                mono: true,
                muted: true,
              }),
            ]),
          ),
        ),
      );
    } catch (error) {
      status.textContent = `could not read the daemon: ${error instanceof Error ? error.message : String(error)}`;
      status.style.color = '#ff6b6b';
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
