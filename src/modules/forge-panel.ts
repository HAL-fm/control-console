/**
 * The workbench: forge an agent from the console.
 *
 * Everything a person does in the factory — pack a bundle, run the suite, scan
 * the image, publish, attest, deploy the template — is a job in `factoryd`.
 * Submitting is instant; the output arrives as lines anyone can read back, so
 * the panel polls while something is running and stops when nothing is.
 */

import { FactoryAgent, FactoryJob, HandoffEntry, Pointer, Session, factoryd, elapsed } from './factoryd-service';

const INK = 'var(--fg, #e6e8ec)';
const MUTE = 'var(--muted, #8b93a1)';
const LINE = 'rgba(128, 140, 160, 0.22)';
const OK = '#3ddc84';
const BAD = '#ff6b6b';
const BUSY = '#e8c547';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, opts: { disabled?: boolean; tone?: 'plain' | 'go' } = {}): HTMLButtonElement {
  const b = el('button', label);
  b.style.fontSize = '11px';
  b.style.padding = '3px 9px';
  b.style.marginRight = '6px';
  b.style.borderRadius = '5px';
  b.style.border = `1px solid ${opts.tone === 'go' ? OK : LINE}`;
  b.style.background = 'transparent';
  b.style.color = opts.tone === 'go' ? OK : INK;
  b.style.cursor = opts.disabled ? 'default' : 'pointer';
  b.style.opacity = opts.disabled ? '0.45' : '1';
  b.disabled = Boolean(opts.disabled);
  b.addEventListener('click', () => {
    if (!opts.disabled) onClick();
  });
  return b;
}

function pill(text: string, colour: string, title?: string): HTMLSpanElement {
  const span = el('span', text);
  span.style.fontSize = '11px';
  span.style.padding = '1px 7px';
  span.style.borderRadius = '999px';
  span.style.border = `1px solid ${colour}`;
  span.style.color = colour;
  if (title) span.title = title;
  return span;
}

function cell(text: string, opts: { mono?: boolean; muted?: boolean; title?: string } = {}): HTMLTableCellElement {
  const td = el('td', text);
  td.style.padding = '5px 9px';
  td.style.borderBottom = `1px solid ${LINE}`;
  td.style.whiteSpace = 'nowrap';
  if (opts.mono) td.style.fontFamily = MONO;
  if (opts.muted) td.style.color = MUTE;
  if (opts.title) td.title = opts.title;
  return td;
}

function head(text: string): HTMLTableCellElement {
  const th = el('th', text);
  th.style.textAlign = 'left';
  th.style.padding = '5px 9px';
  th.style.fontSize = '10px';
  th.style.letterSpacing = '0.08em';
  th.style.textTransform = 'uppercase';
  th.style.color = MUTE;
  th.style.borderBottom = `1px solid ${LINE}`;
  return th;
}

function table(columns: string[]): { table: HTMLTableElement; body: HTMLTableSectionElement } {
  const t = el('table');
  t.style.width = '100%';
  t.style.borderCollapse = 'collapse';
  t.style.fontSize = '12px';
  t.style.color = INK;
  const thead = el('thead');
  const hr = el('tr');
  columns.forEach((c) => hr.appendChild(head(c)));
  thead.appendChild(hr);
  const body = el('tbody');
  t.appendChild(thead);
  t.appendChild(body);
  return { table: t, body };
}

function section(title: string, note: string): { section: HTMLElement; body: HTMLElement } {
  const s = el('section');
  s.style.marginBottom = '22px';
  const h = el('h2', title);
  h.style.fontSize = '14px';
  h.style.fontWeight = '600';
  h.style.margin = '0 0 2px';
  h.style.color = INK;
  const p = el('p', note);
  p.style.margin = '0 0 8px';
  p.style.fontSize = '11px';
  p.style.color = MUTE;
  const body = el('div');
  s.appendChild(h);
  s.appendChild(p);
  s.appendChild(body);
  return { section: s, body };
}

/**
 * The reference a pull, scan or attest must use: `registry/name@sha256:…`.
 *
 * A bare digest is not a reference podman can resolve — `scan.py` and
 * `attest.py` both answer "no local image sha256:…" for one. The registry and
 * name come from the agent's own image, so the string is the same one the
 * image was published under.
 */
function imageRef(agent: FactoryAgent): string | null {
  const digest = agent.image?.digest;
  const ref = agent.image?.references?.[0];
  if (!digest || !ref) return null;
  return `${ref.registry}/${ref.name}@${digest}`;
}

function stateColour(state: FactoryJob['state']): string {
  if (state === 'done') return OK;
  if (state === 'failed') return BAD;
  if (state === 'running') return BUSY;
  if (state === 'cancelled') return MUTE;
  if (state === 'timed_out') return BAD;
  return MUTE;
}

function target(job: FactoryJob): string {
  const name = job.params?.name;
  const tag = job.params?.tag;
  const image = job.params?.image;
  return String(name ?? tag ?? image ?? '—');
}

export function renderForgePanel(): HTMLElement {
  const root = el('div');
  root.style.marginBottom = '26px';
  root.style.padding = '16px 18px';
  root.style.border = `1px solid ${LINE}`;
  root.style.borderRadius = '10px';

  const header = el('div');
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.gap = '10px';
  header.style.marginBottom = '4px';

  const title = el('h2', 'Workbench');
  title.style.fontSize = '15px';
  title.style.fontWeight = '600';
  title.style.margin = '0';
  title.style.color = INK;

  const health = el('span', 'connecting…');
  health.style.fontSize = '11px';
  health.style.color = MUTE;

  header.appendChild(title);
  header.appendChild(health);

  // The session: the repository and branch this service is bound to. Every job
  // runs in that tree, so it is on the header, not in a settings pane.
  const sessionLine = el('span', '');
  sessionLine.style.fontSize = '11px';
  sessionLine.style.color = MUTE;
  sessionLine.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  header.appendChild(sessionLine);

  const note = el('p', 'Pack, test, scan, publish, attest and deploy as jobs; progress is read back while the script runs.');
  note.style.fontSize = '11px';
  note.style.color = MUTE;
  note.style.margin = '0 0 14px';

  const message = el('div');
  message.style.fontSize = '11px';
  message.style.color = MUTE;
  message.style.minHeight = '16px';
  message.style.marginBottom = '10px';

  const agentsSection = section('Agents', 'What can be forged, and what state its bundle is in.');
  const { table: agentsTable, body: agentsBody } = table(['Name', 'Kind', 'Policy', 'Digest', 'Bundle', '']);
  agentsSection.body.appendChild(agentsTable);
  const suiteRow = el('div');
  suiteRow.style.marginTop = '10px';
  agentsSection.body.appendChild(suiteRow);

  const jobsSection = section('Jobs', 'Every job this service has run, newest first. Click one to read its output.');
  const { table: jobsTable, body: jobsBody } = table(['Job', 'Kind', 'Target', 'State', 'Elapsed', 'Last line']);
  jobsSection.body.appendChild(jobsTable);
  const output = el('pre');
  output.style.marginTop = '10px';
  output.style.padding = '10px';
  output.style.maxHeight = '260px';
  output.style.overflow = 'auto';
  output.style.background = 'rgba(0,0,0,0.28)';
  output.style.border = `1px solid ${LINE}`;
  output.style.borderRadius = '6px';
  output.style.fontSize = '11px';
  output.style.fontFamily = MONO;
  output.style.color = INK;
  output.style.whiteSpace = 'pre-wrap';
  output.textContent = '';
  jobsSection.body.appendChild(output);

  const queueSection = section('Outcome queue', 'Runs that did not answer, as the harness wrote them.');
  const queueBody = el('div');
  queueSection.body.appendChild(queueBody);

  const receiptsSection = section('Receipts', 'Attestation receipts on disk.');
  const receiptsBody = el('div');
  receiptsSection.body.appendChild(receiptsBody);

  root.appendChild(header);
  root.appendChild(note);
  root.appendChild(message);
  root.appendChild(agentsSection.section);
  root.appendChild(jobsSection.section);
  root.appendChild(queueSection.section);
  root.appendChild(receiptsSection.section);

  let selectedJob: string | null = null;

  const say = (text: string, colour: string = MUTE) => {
    message.textContent = text;
    message.style.color = colour;
  };

  const submit = async (kind: string, params: Record<string, unknown>, bound?: Session) => {
    try {
      const accepted = await factoryd.submit(kind, params, bound);
      say(`accepted ${kind} as job ${accepted.id}`, OK);
      selectedJob = accepted.id;
      await refresh();
    } catch (error) {
      say(`refused: ${error instanceof Error ? error.message : String(error)}`, BAD);
    }
  };

  let agentsSignature = '';
  const renderAgents = (agents: FactoryAgent[], pointers: Record<string, Pointer>) => {
    // The poll runs every two seconds; rebuilding the rows each time would
    // swap the buttons out under the pointer. Only redraw when something moved.
    const signature = JSON.stringify([agents, pointers]);
    if (signature === agentsSignature) return;
    agentsSignature = signature;
    agentsBody.innerHTML = '';
    agents.forEach((agent) => {
      const pointer = pointers[agent.name];
      const row = el('tr');
      row.appendChild(cell(agent.name, { mono: true }));
      row.appendChild(cell(agent.kind === 'procedure' ? `procedure · ${agent.script ?? ''}` : `microharness · ${agent.permutation ?? '—'}`, { muted: true }));
      row.appendChild(cell(agent.policy ?? '—', { muted: true }));
      row.appendChild(cell((agent.digest ?? '—').slice(0, 12), { mono: true, muted: true, title: agent.digest ?? '' }));

      const bundle = cell('');
      bundle.appendChild(pill(agent.packed ? 'packed' : 'not packed', agent.packed ? OK : MUTE));
      if (agent.template) {
        bundle.appendChild(document.createTextNode(' '));
        bundle.appendChild(pill('template', OK));
      }
      if (pointer) {
        bundle.appendChild(document.createTextNode(' '));
        bundle.appendChild(
          pill(
            `at ${pointer.template.slice(0, 8)}`,
            OK,
            `${pointer.agent} → ${pointer.template}\nbranch ${pointer.branch ?? '—'}`,
          ),
        );
      }
      row.appendChild(bundle);

      const ref = imageRef(agent);
      const actions = cell('');
      actions.appendChild(
        button('Pack', () => {
          void submit('pack', { name: agent.name });
        }, { tone: 'go' }),
      );
      actions.appendChild(
        button('Pull', () => {
          // Pull by digest: what lands in the store is the image that was
          // asked for, and the job reads the digest back out of podman.
          void submit('pull', { image: ref }, session ?? undefined);
        }, { disabled: !ref }),
      );
      actions.appendChild(
        button('Scan', () => {
          // Scan the image this agent actually runs, and name the reports after
          // it: scanning the runtime's default would clobber t0's SBOM.
          void submit('scan', { name: agent.name, image: ref }, session ?? undefined);
        }, { disabled: !ref }),
      );
      actions.appendChild(
        button(pointer ? 'Redeploy' : 'Deploy', () => {
          // A template's id is a hash of {image, arguments}, so a changed bundle
          // deploys as a new template. The pointer is what lets the service
          // retire the one before instead of leaving two current.
          void submit('deploy', { name: agent.name });
        }, { disabled: !agent.template }),
      );
      actions.appendChild(
        button('Attest', () => {
          // `attest.py` builds a statement over an image it can resolve, and
          // cross-checks it against a running agent: it needs the same
          // reference the pull used, not a bare digest.
          void submit('attest', { agent: agent.name, image: ref }, session ?? undefined);
        }, { disabled: !ref }),
      );
      row.appendChild(actions);

      agentsBody.appendChild(row);
    });

    suiteRow.innerHTML = '';
    suiteRow.appendChild(
      button('Run the suite', () => {
        void submit('test', {});
      }),
    );
    suiteRow.appendChild(
      button('Scan the image', () => {
        void submit('scan', {});
      }),
    );
    suiteRow.appendChild(
      button('Publish the image', () => {
        void submit('publish', {});
      }),
    );
  };

  const renderJobs = async (jobs: FactoryJob[]) => {
    jobsBody.innerHTML = '';
    if (jobs.length === 0) {
      const row = el('tr');
      const td = cell('nothing has run yet', { muted: true });
      td.colSpan = 6;
      row.appendChild(td);
      jobsBody.appendChild(row);
      return;
    }

    jobs.forEach((job) => {
      const row = el('tr');
      row.style.cursor = 'pointer';
      row.appendChild(cell(job.id, { mono: true, muted: true }));
      row.appendChild(cell(job.kind));

      const targetCell = cell(target(job), { muted: true });
      row.appendChild(targetCell);

      const stateCell = cell('');
      stateCell.appendChild(pill(job.state, stateColour(job.state)));
      row.appendChild(stateCell);

      row.appendChild(cell(elapsed(job), { muted: true }));

      const last = job.output && job.output.length > 0 ? job.output[job.output.length - 1] : '';
      row.appendChild(cell((last || job.error || '').slice(0, 90), { muted: true }));

      row.addEventListener('click', () => {
        selectedJob = job.id;
        void refresh();
      });
      if (job.id === selectedJob) row.style.background = 'rgba(128,140,160,0.10)';
      jobsBody.appendChild(row);
    });

    if (selectedJob) {
      try {
        const detail = await factoryd.job(selectedJob);
        const lines = detail.output ?? [];
        output.textContent = [`$ ${(detail.argv ?? []).join(' ')}`, ...lines].join('\n');
        output.scrollTop = output.scrollHeight;
      } catch {
        output.textContent = '';
      }
    }
  };

  const renderQueue = (path: string, exists: boolean, entries: HandoffEntry[]) => {
    queueBody.innerHTML = '';
    const meta = el('div', exists ? `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} · ${path}` : `no queue at ${path}`);
    meta.style.fontSize = '11px';
    meta.style.color = MUTE;
    meta.style.marginBottom = '6px';
    queueBody.appendChild(meta);

    if (!entries.length) return;
    const { table: queueTable, body } = table(['Status', 'Agent', 'Reason', 'Steps', 'Tools']);
    entries
      .slice(-6)
      .reverse()
      .forEach((entry) => {
        const row = el('tr');
        const statusCell = cell('');
        statusCell.appendChild(pill(String(entry.status ?? 'unknown'), entry.status === 'answered' ? OK : BAD));
        row.appendChild(statusCell);
        row.appendChild(cell(String(entry.agent ?? '—'), { mono: true }));
        row.appendChild(cell(String(entry.reason ?? '').slice(0, 70), { muted: true }));
        row.appendChild(cell(String(entry.steps ?? '—'), { muted: true }));
        row.appendChild(cell(String(entry.tool_calls ?? '—'), { muted: true }));
        body.appendChild(row);
      });
    queueBody.appendChild(queueTable);
  };

  const renderReceipts = (receipts: Array<{ name: string; bytes: number; modified: number }>) => {
    receiptsBody.innerHTML = '';
    const line = el('div', receipts.length ? `${receipts.length} files · newest ${receipts[0].name}` : 'none on disk');
    line.style.fontSize = '11px';
    line.style.color = MUTE;
    receiptsBody.appendChild(line);
  };

  let running = true;
  let announced = false;
  let session: Session | null = null;
  const refresh = async () => {
    try {
      const [agents, jobs, report, pointers] = await Promise.all([
        factoryd.agents(),
        factoryd.jobs(),
        factoryd.health(),
        factoryd.pointers(),
      ]);
      if (!announced) {
        announced = true;
        console.info('[forge] factoryd reachable; agents:', agents.map((a) => a.name).join(', '));
      }
      session = report.session;
      // The session is the tree every job runs in: repo, branch, and whether
      // there is work in it that a forge would run over.
      const where = report.session;
      sessionLine.textContent = where.branch
        ? `${where.repo} → ${where.branch} @ ${where.head ?? '?'}${
            where.dirty ? ` · ${where.dirty} changed` : ' · clean'
          }`
        : 'no branch';
      sessionLine.style.color = where.dirty ? BUSY : MUTE;
      sessionLine.title = where.root;
      renderAgents(agents, pointers);
      await renderJobs(jobs);
      const queue = await factoryd.handoff();
      renderQueue(queue.path, queue.exists, queue.entries);
      renderReceipts(await factoryd.receipts());
      const busy = jobs.filter((job) => job.state === 'running' || job.state === 'queued').length;
      health.textContent = busy ? `${busy} running` : 'idle';
      health.style.color = busy ? BUSY : OK;
    } catch (error) {
      health.textContent = 'offline';
      health.style.color = BAD;
      console.warn('[forge] factoryd unreachable:', error instanceof Error ? error.message : String(error));
      say(`factoryd is not answering on 127.0.0.1:8790 — start it with python3 factory/factoryd.py --port 8790`, BAD);
      running = false;
    }
  };

  void refresh();

  // Poll while the panel is on screen: jobs run for minutes, and this is a
  // loopback call every two seconds, not a page load.
  const timer = window.setInterval(() => {
    if (!document.body.contains(root)) {
      window.clearInterval(timer);
      return;
    }
    if (!running) return;
    void refresh();
  }, 2000);

  return root;
}
