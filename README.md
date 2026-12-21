# Control Console — Mesh Browser / Sovereign Substrate

> **Status: early prototype.** Control Console was essentially one-shot by Gemini. It is an
> attempt to unify an agentic DevSecOps console in a single desktop app. Expect
> rough edges, unfinished corners, and features that are mocked or only partly
> wired up. Read [Prototype Status & Security Caveats](#prototype-status--security-caveats)
> before pointing it at anything real.

Control Console is a [Tauri 2](https://tauri.app/) desktop app (Rust + vanilla TypeScript)
that tries to put the pieces of a self-hosted, agent-driven operations setup
behind one browser-like shell. Its home page, `mesh://home`, is a board of
portal cards. Each card opens a built-in surface (`mesh://…` routes) or an
external page.

## What's inside

| Area | What it does | Where |
| --- | --- | --- |
| Desktop shell | Tabs, workspaces, panels, omnibox, portal cards, child webviews for external pages | `src/modules/tab-manager.ts`, `workspace-manager.ts`, `panel-manager.ts`, `card-manager.ts`, `src-tauri/src/lib.rs` |
| Nebula mesh sidecar | Runs a [slackhq/nebula](https://github.com/slackhq/nebula) overlay node built from Go as a sidecar binary; Nebula Commander enrollment UI | `src-tauri/nebula-go/`, `src-tauri/src/nebula.rs`, `src/modules/nebula-*.ts` |
| Matrix client | Homeserver connection, rooms and messages through matrix-rust-sdk | `src-tauri/src/matrix.rs`, `src/modules/matrix-client.ts` |
| Git profiles | libgit2 clone/status/commit/push with multiple git host profiles, no host git required | `src-tauri/src/git_sovereign.rs`, `src/modules/git-profile-manager.ts`, `code-studio.ts` |
| OpenBao trust manager | OpenBao client, token and policy inspection, KV-v2 browsing, local Ed25519 keyring | `src/modules/trust-manager.ts` |
| Provenance ledger | CloudEvents 1.0 records of what the person and their agents did | `src/modules/provenance-ledger.ts` |
| Bring-your-own agent | vLLM / llama.cpp / Ollama over OpenAI-compatible HTTP, or local WebGPU via web-llm | `src/modules/byo-agent-service.ts` |
| Dev cockpit | DevTools views, DOM/host filesystem browsers, sovereign terminal, package manager, WASM playground | `src/modules/devtools-*.ts`, `host-fs.ts`, `dom-fs.ts`, `sovereign-terminal.ts`, `wasm-*.ts` |
| Setup wizard | Five steps: participant keyring → OpenBao → workspace & git → Matrix → runtime | `src/modules/config-wizard.ts` |

## Standout: the OpenBao client-side bootstrap

The most interesting part of Control Console is how it starts from OpenBao **on the
client side**, using the token's own permissions to decide what to show:

1. **Native bridge, no CORS.** OpenBao calls go through the Rust command
   `mesh_http_request` instead of the webview's `fetch`, so browser CORS rules
   and private-network restrictions don't get in the way of reaching a local or
   mesh-only OpenBao.
2. **Who am I?** It calls `/v1/auth/token/lookup-self` to read the token's
   identity, TTL and attached ACL policies.
3. **What am I allowed to do?** For each policy it fetches the policy HCL from
   `/v1/sys/policies/acl/<name>` and parses the `path` rules and their
   capabilities.
4. **What can I reach?** From those rules it works out the KV-v2 mounts and
   path prefixes the token can reach, along with the capabilities on each, and
   lists and reads the secrets under them.
5. **Wire up the rest.** The setup wizard can then fill in other settings, such
   as the Matrix access token, straight from a secret in the vault.
6. **Leave a trail.** Each step (config update, path mapping, secret reads and
   writes) is recorded as a CloudEvent in the provenance ledger.

In short, the console shapes itself around what the presented token is allowed
to see, rather than around a hardcoded list of paths.

## Build and run

Prerequisites: Node 22+, a Rust toolchain that supports edition 2024, Go (to
build the Nebula sidecar from `src-tauri/nebula-go/`), and on Linux the Tauri
system libraries:

```sh
# Debian / Ubuntu
sudo apt-get install -y pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev \
  libsoup-3.0-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev build-essential
```

```sh
npm install
npm run build        # type-check + bundle the page into dist/
npm run tauri dev    # run the app
npm run tauri build  # installable bundle
```

`src-tauri/build.rs` builds the Nebula sidecar into `src-tauri/binaries/`
(git-ignored) during the Rust build.

## Prototype Status & Security Caveats

Please read this before using Control Console with real credentials or infrastructure.

- **Early prototype, neglected for a while.** It was essentially one-shot by
  Gemini and has not been tested end-to-end against live production services
  (OpenBao, Matrix, Nebula, Nebula Commander, git hosts or model servers).
- **Secrets in `localStorage`.** OpenBao tokens, fetched secret values, Matrix
  access tokens, git-profile tokens, Nebula Commander API keys and Nebula node
  private keys are currently stored in the webview's plaintext `localStorage`.
  They have not yet been moved to the OS keyring or kept in Rust memory.
- **No URL allowlist on the native HTTP bridge.** `mesh_http_request` will send
  a request to any URL with any headers it is given.
- **Certificate issuance is simulated.** `issueLeafCertificate` builds a
  placeholder record with `Math.random()` serial and fingerprint values. It does
  not generate keys or call OpenBao PKI, so it is a demo, not real PKI issuance.
- **Only token auth is implemented for OpenBao.** AppRole and mTLS appear as
  options in the UI, but only token authentication works.
- **Nebula Commander sign-in uses `/api/auth/dev-token`.** That is a development
  login path, not a production authentication flow.
- **Basic CSP.** A Content Security Policy is now set, but it still allows
  inline styles, HTTPS script sources (for CDN package imports) and WebAssembly
  compilation, and it has not been tested in a running window.

## License

[MIT](LICENSE) © 2026 HAL-fm
