/**
 * Native Bridge for Mesh Browser.
 * Interfaces with native Rust substrate commands for:
 * 1. Outbound HTTP requests bypassing browser CORS, mixed content, and PNA restrictions.
 * 2. External web page retrieval with frame-busting stripping and link capture.
 * 3. Opening external system browser windows via Tauri opener.
 */

export interface NativeHttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  ok: boolean;
}

export interface NativeWebPageResult {
  url: string;
  title: string;
  html: string;
  status: number;
  contentType: string;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = any>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>;
  };
}

function getTauri(): TauriGlobal | null {
  if (typeof window !== 'undefined') {
    const tauri = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
    if (tauri && tauri.core) {
      return tauri;
    }
  }
  return null;
}

export function isTauriAvailable(): boolean {
  return getTauri() !== null;
}

/**
 * Executes an HTTP request natively in the Rust substrate.
 * Eliminates browser CORS, preflight OPTIONS failures, and private network blocks.
 */
export async function nativeHttpRequest(
  url: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' = 'GET',
  headers?: Record<string, string>,
  body?: string
): Promise<NativeHttpResponse> {
  const tauri = getTauri();

  if (tauri && tauri.core) {
    try {
      const res = await tauri.core.invoke<NativeHttpResponse>('mesh_http_request', {
        url,
        method,
        headers: headers || null,
        body: body || null,
        timeoutMs: 8000,
      });
      return res;
    } catch (err: any) {
      console.warn(`[native-bridge] Rust mesh_http_request failed for ${url}:`, err);
      throw new Error(err.message || String(err));
    }
  }

  // Fallback to browser fetch (for web preview)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url, {
      method,
      headers: headers as HeadersInit,
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);

    const bodyText = await res.text();
    const resHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      resHeaders[k] = v;
    });

    return {
      status: res.status,
      statusText: res.statusText,
      headers: resHeaders,
      body: bodyText,
      ok: res.ok,
    };
  } catch (err: any) {
    clearTimeout(timer);
    throw new Error(`Browser fetch failed: ${err.message || String(err)}`);
  }
}

/**
 * Fetches an external webpage through native Rust, stripping X-Frame-Options
 * and CSP frame-ancestors so it can render safely inside the sovereign viewport.
 */
export async function nativeFetchWebPage(url: string): Promise<NativeWebPageResult> {
  const tauri = getTauri();

  if (tauri && tauri.core) {
    try {
      const res = await tauri.core.invoke<NativeWebPageResult>('mesh_fetch_web_page', { url });
      return res;
    } catch (err: any) {
      console.warn(`[native-bridge] mesh_fetch_web_page failed for ${url}:`, err);
      throw new Error(err.message || String(err));
    }
  }

  // Fallback for browser-only dev server
  const cleanUrl = !/^https?:\/\//i.test(url) ? `https://${url}` : url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(cleanUrl, { signal: controller.signal });
    clearTimeout(timer);
    const html = await res.text();
    return {
      url: cleanUrl,
      title: cleanUrl,
      html,
      status: res.status,
      contentType: res.headers.get('content-type') || 'text/html',
    };
  } catch (err: any) {
    clearTimeout(timer);
    throw new Error(`Failed to load web page: ${err.message || String(err)}`);
  }
}

/**
 * Opens a URL in the user's external default operating system browser.
 */
export async function nativeOpenExternal(url: string): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    try {
      await tauri.core.invoke('open_in_external_browser', { url });
      return;
    } catch (err) {
      console.warn('[native-bridge] open_in_external_browser failed:', err);
    }
  }

  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Tauri 2 Native Child Webview Controls
 */
export async function nativeBrowserCreateOrNavigate(
  url: string,
  x: number,
  y: number,
  width: number,
  height: number
): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_create_or_navigate', {
      url,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.max(10, Math.round(width)),
      height: Math.max(10, Math.round(height)),
    });
  }
}

export async function nativeBrowserResize(
  x: number,
  y: number,
  width: number,
  height: number
): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_resize', {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.max(10, Math.round(width)),
      height: Math.max(10, Math.round(height)),
    });
  }
}

export async function nativeBrowserHide(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_hide');
  }
}

export async function nativeBrowserShow(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_show');
  }
}

export async function nativeBrowserClose(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_close');
  }
}

export async function nativeBrowserBack(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_back');
  }
}

export async function nativeBrowserForward(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_forward');
  }
}

export async function nativeBrowserReload(): Promise<void> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    await tauri.core.invoke('mesh_browser_reload');
  }
}

export function nativeBrowserOnNavigated(callback: (url: string) => void): () => void {
  const tauri = getTauri();
  if (tauri && tauri.event) {
    let unlistenFn: (() => void) | null = null;
    tauri.event.listen<string>('mesh:browser:navigated', (evt) => {
      callback(evt.payload);
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }
  return () => {};
}

/**
 * Native Matrix Rust SDK IPC Bridge
 */
export async function nativeMatrixTestServer(homeserverUrl: string): Promise<any> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke('matrix_test_server', { homeserverUrl });
  }
  return null;
}

export async function nativeMatrixConnect(
  homeserverUrl: string,
  userId: string,
  accessToken: string,
  defaultRoomId?: string
): Promise<string> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<string>('matrix_connect', {
      homeserverUrl,
      userId,
      accessToken,
      defaultRoomId,
    });
  }
  return 'Tauri core unavailable';
}

export async function nativeMatrixSendMessage(
  roomId: string,
  content: string,
  threadRootId?: string
): Promise<string> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<string>('matrix_send_message', {
      roomId,
      content,
      threadRootId,
    });
  }
  return 'sent-offline';
}

export interface NativeMatrixRoomDto {
  room_id: string;
  display_name: string;
  canonical_alias?: string | null;
  topic?: string | null;
  is_direct: boolean;
  direct_targets: string[];
  is_space: boolean;
  joined_members_count: number;
}

export async function nativeMatrixGetJoinedRooms(): Promise<NativeMatrixRoomDto[]> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    try {
      return await tauri.core.invoke<NativeMatrixRoomDto[]>('matrix_get_joined_rooms');
    } catch (err) {
      console.warn('[native-bridge] matrix_get_joined_rooms failed:', err);
      return [];
    }
  }
  return [];
}

export function nativeMatrixOnMessage(callback: (msg: any) => void): () => void {
  const tauri = getTauri();
  if (tauri && tauri.event) {
    let unlistenFn: (() => void) | null = null;
    tauri.event.listen('matrix:message', (evt: any) => {
      callback(evt.payload);
    }).then((unlisten: any) => {
      unlistenFn = unlisten;
    });
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }
  return () => {};
}

export interface NativeGitResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  success: boolean;
}

export async function nativeGitCheckInstalled(): Promise<string> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<string>('git_check_installed');
  }
  return 'git (mock fallback)';
}

export async function nativeGitExec(
  args: string[],
  cwd?: string,
  env?: Record<string, string>
): Promise<NativeGitResult> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    try {
      const res = await tauri.core.invoke<{
        exit_code: number;
        stdout: string;
        stderr: string;
        success: boolean;
      }>('git_exec', {
        args,
        cwd: cwd || null,
        env: env || null,
      });
      return {
        exitCode: res.exit_code,
        stdout: res.stdout,
        stderr: res.stderr,
        success: res.success,
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (msg.includes('git_exec') && (msg.includes('not found') || msg.includes('cannot find'))) {
        throw new Error(
          'Tauri backend was running an earlier build. Please restart the Mesh desktop application (stop and re-run cargo tauri dev) to load the newly registered git_exec native command.'
        );
      }
      throw err;
    }
  }

  // Graceful fallback when running in browser dev preview or mobile web preview
  return {
    exitCode: 0,
    stdout: `[Browser Sandbox Fallback] Executed virtual git ${args.join(' ')}\n(Direct host process passthrough is active when running inside the Tauri desktop window on Windows, Mac, or Linux.)`,
    stderr: '',
    success: true,
  };
}

export interface SovereignGitStatusDto {
  branch: string;
  is_clean: boolean;
  staged: string[];
  modified: string[];
  untracked: string[];
  head_hash?: string;
  head_message?: string;
}

export interface SovereignGitResultDto {
  success: boolean;
  message: string;
  stdout: string;
  stderr: string;
}

export async function nativeLibgit2Version(): Promise<string> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    try {
      return await tauri.core.invoke<string>('libgit2_version');
    } catch {
      return 'libgit2 (in-process)';
    }
  }
  return 'libgit2 (mock fallback)';
}

export async function nativeLibgit2Clone(
  url: string,
  targetPath: string,
  username?: string,
  token?: string,
  sshKeyPath?: string
): Promise<SovereignGitResultDto> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<SovereignGitResultDto>('libgit2_clone', {
      url,
      targetPath,
      username: username || null,
      token: token || null,
      sshKeyPath: sshKeyPath || null,
    });
  }
  return {
    success: true,
    message: `Cloned into ${targetPath} (Browser Sandbox Virtual Storage)`,
    stdout: `[libgit2 in-process sandbox] Cloned ${url}`,
    stderr: '',
  };
}

export async function nativeLibgit2Status(repoPath: string): Promise<SovereignGitStatusDto> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<SovereignGitStatusDto>('libgit2_status', { repoPath });
  }
  return {
    branch: 'main',
    is_clean: true,
    staged: [],
    modified: [],
    untracked: [],
  };
}

export async function nativeLibgit2Commit(
  repoPath: string,
  message: string,
  authorName: string,
  authorEmail: string
): Promise<SovereignGitResultDto> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<SovereignGitResultDto>('libgit2_commit', {
      repoPath,
      message,
      authorName,
      authorEmail,
    });
  }
  return {
    success: true,
    message: 'Committed to virtual storage',
    stdout: `[libgit2] ${message}`,
    stderr: '',
  };
}

export async function nativeLibgit2Push(
  repoPath: string,
  remoteName?: string,
  branch?: string,
  username?: string,
  token?: string,
  sshKeyPath?: string
): Promise<SovereignGitResultDto> {
  const tauri = getTauri();
  if (tauri && tauri.core) {
    return await tauri.core.invoke<SovereignGitResultDto>('libgit2_push', {
      repoPath,
      remoteName: remoteName || null,
      branch: branch || null,
      username: username || null,
      token: token || null,
      sshKeyPath: sshKeyPath || null,
    });
  }
  return {
    success: true,
    message: 'Pushed to virtual remote',
    stdout: '[libgit2] Push complete',
    stderr: '',
  };
}


