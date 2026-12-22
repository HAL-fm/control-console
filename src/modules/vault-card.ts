/**
 * The vault card: the factory's secret, and the one act that makes it usable.
 *
 * Secret zero is a passphrase a person types. Sealing turns a token into
 * ciphertext under that passphrase; unlocking derives the key, decrypts the
 * token, and keeps it in Rust for the session. The renderer never receives the
 * token — it receives `{sealed, unlocked, endpoint, label, sealed_at}` and
 * nothing else, which is why this card can show that the vault is open without
 * ever holding what is inside it.
 */

const INK = 'var(--fg, #e6e8ec)';
const MUTE = 'var(--muted, #8b93a1)';
const LINE = 'rgba(128, 140, 160, 0.22)';
const OK = '#3ddc84';
const BAD = '#ff6b6b';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

interface VaultStatus {
  sealed: boolean;
  unlocked: boolean;
  endpoint: string | null;
  label: string | null;
  sealed_at: number | null;
  unlocked_at: number | null;
  path: string;
}

interface Invoke {
  core: { invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
}

function tauri(): Invoke | null {
  const api = (window as unknown as { __TAURI__?: Invoke }).__TAURI__;
  return api && api.core ? api : null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function when(seconds: number | null): string {
  if (!seconds) return '—';
  const at = new Date(seconds * 1000);
  return at.toLocaleString();
}

function field(label: string, type: string, placeholder: string): { row: HTMLElement; input: HTMLInputElement } {
  const row = el('div');
  row.style.display = 'flex';
  row.style.flexDirection = 'column';
  row.style.gap = '3px';
  const name = el('label', label);
  name.style.fontSize = '10px';
  name.style.color = MUTE;
  name.style.textTransform = 'uppercase';
  name.style.letterSpacing = '0.04em';
  const input = el('input');
  input.type = type;
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.style.fontFamily = MONO;
  input.style.fontSize = '12px';
  input.style.padding = '5px 7px';
  input.style.borderRadius = '6px';
  input.style.border = `1px solid ${LINE}`;
  input.style.background = 'transparent';
  input.style.color = INK;
  row.appendChild(name);
  row.appendChild(input);
  return { row, input };
}

function action(label: string, onClick: () => void, tone: 'plain' | 'go' = 'plain'): HTMLButtonElement {
  const b = el('button', label);
  b.style.fontSize = '11px';
  b.style.padding = '4px 10px';
  b.style.borderRadius = '6px';
  b.style.cursor = 'pointer';
  b.style.border = `1px solid ${tone === 'go' ? OK : LINE}`;
  b.style.color = tone === 'go' ? OK : INK;
  b.style.background = 'transparent';
  b.addEventListener('click', onClick);
  return b;
}

export function renderVaultCard(): HTMLElement {
  const root = el('div');
  root.style.marginBottom = '18px';
  root.style.padding = '12px 14px';
  root.style.border = `1px solid ${LINE}`;
  root.style.borderRadius = '10px';

  const head = el('div');
  head.style.display = 'flex';
  head.style.alignItems = 'center';
  head.style.gap = '10px';
  const title = el('strong', 'Vault');
  title.style.fontSize = '12px';
  title.style.color = INK;
  const state = el('span', 'reading…');
  state.style.fontSize = '11px';
  state.style.color = MUTE;
  const where = el('span', '');
  where.style.fontSize = '10px';
  where.style.color = MUTE;
  where.style.fontFamily = MONO;
  head.appendChild(title);
  head.appendChild(state);
  head.appendChild(where);

  const note = el('p', 'A passphrase opens a sealed token; the token stays in Rust and never reaches this page.');
  note.style.fontSize = '10px';
  note.style.color = MUTE;
  note.style.margin = '6px 0 10px';

  const controls = el('div');
  controls.style.display = 'flex';
  controls.style.alignItems = 'flex-end';
  controls.style.gap = '8px';
  controls.style.flexWrap = 'wrap';

  const pass = field('passphrase', 'password', 'at least 12 characters');
  pass.input.style.minWidth = '260px';
  controls.appendChild(pass.row);

  const unlock = action('Unlock', () => void open(), 'go');
  const lock = action('Lock', () => void close());
  controls.appendChild(unlock);
  controls.appendChild(lock);

  const message = el('div', '');
  message.style.fontSize = '11px';
  message.style.color = MUTE;
  message.style.minHeight = '15px';
  message.style.marginTop = '8px';

  // Sealing is the operator's one act with a token in hand, so it is folded
  // away: it should not be one stray click from a working factory.
  const details = el('details');
  details.style.marginTop = '10px';
  const summary = el('summary', 'Seal a token');
  summary.style.fontSize = '11px';
  summary.style.color = MUTE;
  summary.style.cursor = 'pointer';
  details.appendChild(summary);

  const sealBody = el('div');
  sealBody.style.display = 'flex';
  sealBody.style.flexDirection = 'column';
  sealBody.style.gap = '8px';
  sealBody.style.marginTop = '8px';
  const token = field('token', 'password', 'the vault token, pasted once');
  const endpoint = field('endpoint', 'text', 'http://127.0.0.1:8200');
  endpoint.input.value = 'http://127.0.0.1:8200';
  const label = field('label', 'text', 'factory');
  label.input.value = 'factory';
  const sealPass = field('passphrase', 'password', 'twice if you like — this is the one that matters');
  const sealButton = action('Seal', () => void seal());
  sealBody.appendChild(token.row);
  sealBody.appendChild(endpoint.row);
  sealBody.appendChild(label.row);
  sealBody.appendChild(sealPass.row);
  sealBody.appendChild(sealButton);
  details.appendChild(sealBody);

  root.appendChild(head);
  root.appendChild(note);
  root.appendChild(controls);
  root.appendChild(message);
  root.appendChild(details);

  let busy = false;

  const say = (text: string, colour: string = MUTE) => {
    message.textContent = text;
    message.style.color = colour;
  };

  const draw = (status: VaultStatus) => {
    if (status.unlocked) {
      state.textContent = `unlocked · ${status.label || 'token'}`;
      state.style.color = OK;
      unlock.disabled = true;
      lock.disabled = false;
      say(`open since ${when(status.unlocked_at)}`);
    } else if (status.sealed) {
      state.textContent = `sealed · ${status.label || 'token'}`;
      state.style.color = MUTE;
      unlock.disabled = false;
      lock.disabled = true;
      say(`sealed ${when(status.sealed_at)} — a passphrase opens it`);
    } else {
      state.textContent = 'not sealed';
      state.style.color = MUTE;
      unlock.disabled = true;
      lock.disabled = true;
      say(`nothing sealed yet at ${status.path}`);
    }
    where.textContent = status.endpoint ? `${status.endpoint}` : '';
    where.title = status.path;
  };

  const refresh = async () => {
    const api = tauri();
    if (!api) {
      state.textContent = 'no native bridge';
      state.style.color = BAD;
      return;
    }
    try {
      draw(await api.core.invoke<VaultStatus>('vault_status'));
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      console.warn('[vault] status failed:', said);
      say(`could not read the vault: ${said}`, BAD);
    }
  };

  const open = async () => {
    const api = tauri();
    if (!api || busy) return;
    if (!pass.input.value) {
      say('type the passphrase first', BAD);
      return;
    }
    busy = true;
    try {
      const status = await api.core.invoke<VaultStatus>('vault_unlock', { passphrase: pass.input.value });
      draw(status);
    } catch (error) {
      // The passphrase never appears in the error the Rust side returns; keep
      // it that way here too by showing only what came back.
      say(error instanceof Error ? error.message : String(error), BAD);
    } finally {
      // Whether it worked or not, the field should not keep it.
      pass.input.value = '';
      busy = false;
    }
  };

  const close = async () => {
    const api = tauri();
    if (!api || busy) return;
    busy = true;
    try {
      draw(await api.core.invoke<VaultStatus>('vault_lock'));
      say('locked — the token is no longer in memory');
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), BAD);
    } finally {
      busy = false;
    }
  };

  const seal = async () => {
    const api = tauri();
    if (!api || busy) return;
    if (!token.input.value || !sealPass.input.value) {
      say('a token and a passphrase are both needed', BAD);
      return;
    }
    busy = true;
    try {
      const status = await api.core.invoke<VaultStatus>('vault_seal', {
        token: token.input.value,
        passphrase: sealPass.input.value,
        endpoint: endpoint.input.value,
        label: label.input.value || 'factory',
      });
      draw(status);
      say('sealed — only that passphrase opens it now', OK);
      details.open = false;
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), BAD);
    } finally {
      token.input.value = '';
      sealPass.input.value = '';
      busy = false;
    }
  };

  void refresh();
  // The vault is opened and closed by hand, so a slow poll is enough to notice
  // a seal made in another window.
  const timer = window.setInterval(() => {
    if (!document.body.contains(root)) {
      window.clearInterval(timer);
      return;
    }
    if (!busy) void refresh();
  }, 15000);

  return root;
}
