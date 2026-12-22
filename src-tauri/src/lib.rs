
pub mod matrix;
pub mod git_sovereign;
pub mod nebula;
pub mod vault;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl, WebviewWindowBuilder};

static BROWSER_GEOMETRY: Mutex<Option<(f64, f64, f64, f64)>> = Mutex::new(None);

pub(crate) fn log_diagnostic(msg: &str) {
    if let Ok(mut file) = OpenOptions::new()
        .create(true)
        .append(true)
        .open("tauri_runtime.log")
    {
        let _ = writeln!(file, "[{}] {}", chrono_or_simple(), msg);
    }
}

fn chrono_or_simple() -> String {
    format!("{:?}", std::time::SystemTime::now())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub extension: Option<String>,
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
fn fs_read_dir(path: String) -> Result<Vec<FsEntry>, String> {
    let p = if path.is_empty() || path == "." || path == "/" {
        std::env::current_dir().map_err(|e| e.to_string())?
    } else {
        PathBuf::from(path)
    };

    let entries = fs::read_dir(&p).map_err(|e| format!("Cannot read dir {:?}: {}", p, e))?;
    let mut list = Vec::new();

    for entry in entries.flatten() {
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let name = entry.file_name().to_string_lossy().to_string();
        let file_path = entry.path().to_string_lossy().to_string();
        let extension = entry.path().extension().map(|e| e.to_string_lossy().to_string());

        list.push(FsEntry {
            name,
            path: file_path,
            is_dir,
            size,
            extension,
        });
    }

    list.sort_by(|a, b| {
        b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(list)
}

#[tauri::command]
fn fs_read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Cannot read file {}: {}", path, e))
}

#[tauri::command]
fn fs_write_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("Cannot write file {}: {}", path, e))
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct HttpResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: std::collections::HashMap<String, String>,
    pub body: String,
    pub ok: bool,
}

#[tauri::command]
fn mesh_http_request(
    url: String,
    method: Option<String>,
    headers: Option<std::collections::HashMap<String, String>>,
    body: Option<String>,
    _timeout_ms: Option<u64>,
) -> Result<HttpResponse, String> {
    let method = method.unwrap_or_else(|| "GET".to_string()).to_uppercase();
    let resp_res = match method.as_str() {
        "POST" | "PUT" | "PATCH" => {
            let mut req = match method.as_str() {
                "POST" => ureq::post(&url),
                "PUT" => ureq::put(&url),
                _ => ureq::patch(&url),
            };
            if let Some(h) = headers {
                for (k, v) in h {
                    req = req.header(&k, &v);
                }
            }
            if let Some(b) = body {
                req.send(b.as_bytes())
            } else {
                req.send(&[])
            }
        }
        _ => {
            let mut req = match method.as_str() {
                "DELETE" => ureq::delete(&url),
                "HEAD" => ureq::head(&url),
                _ => ureq::get(&url),
            };
            if let Some(h) = headers {
                for (k, v) in h {
                    req = req.header(&k, &v);
                }
            }
            req.call()
        }
    };

    match resp_res {
        Ok(mut resp) => {
            let status = resp.status().as_u16();
            let status_text = resp.status().to_string();
            let mut res_headers = std::collections::HashMap::new();
            for (k, v) in resp.headers() {
                if let Ok(val_str) = v.to_str() {
                    res_headers.insert(k.to_string(), val_str.to_string());
                }
            }
            let body_str = resp.body_mut().read_to_string().map_err(|e| e.to_string())?;
            Ok(HttpResponse {
                status,
                status_text,
                headers: res_headers,
                body: body_str,
                ok: status >= 200 && status < 300,
            })
        }
        Err(e) => Err(format!("HTTP request to {} failed: {}", url, e)),
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct WebPageResult {
    pub url: String,
    pub title: String,
    pub html: String,
    pub status: u16,
    pub content_type: String,
}

#[tauri::command]
fn mesh_fetch_web_page(url: String) -> Result<WebPageResult, String> {
    let target_url = if !url.starts_with("http://") && !url.starts_with("https://") {
        format!("https://{}", url)
    } else {
        url
    };

    let req = ureq::get(&target_url)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")
        .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
        .header("Accept-Language", "en-US,en;q=0.9");

    let mut resp = req.call().map_err(|e| format!("Failed to load {}: {}", target_url, e))?;
    let status = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("text/html")
        .to_string();

    let raw_html = resp.body_mut().read_to_string().map_err(|e| e.to_string())?;

    // Extract title
    let title = if let Some(start) = raw_html.find("<title>") {
        if let Some(end) = raw_html[start..].find("</title>") {
            raw_html[start + 7..start + end].trim().to_string()
        } else {
            target_url.clone()
        }
    } else {
        target_url.clone()
    };

    // Inject <base href="..."> and navigation capture script right after <head> or at beginning of HTML
    let base_tag = format!("<base href=\"{}\" />\n", target_url);
    let nav_script = r#"
<script>
(function() {
  function handleLink(e) {
    var a = e.target.closest('a');
    if (a && a.href && !a.href.startsWith('javascript:') && !a.href.startsWith('#')) {
      e.preventDefault();
      e.stopPropagation();
      window.parent.postMessage({ type: 'mesh:navigate', url: a.href }, '*');
    }
  }
  function handleForm(e) {
    var form = e.target;
    if (form && form.action) {
      if ((form.method || 'GET').toUpperCase() === 'GET') {
        e.preventDefault();
        e.stopPropagation();
        var formData = new FormData(form);
        var params = new URLSearchParams(formData).toString();
        var sep = form.action.indexOf('?') >= 0 ? '&' : '?';
        var target = form.action + sep + params;
        window.parent.postMessage({ type: 'mesh:navigate', url: target }, '*');
      }
    }
  }
  document.addEventListener('click', handleLink, true);
  document.addEventListener('submit', handleForm, true);
})();
</script>
"#;
    let inject_block = format!("{}{}", base_tag, nav_script);

    let processed_html = if let Some(head_idx) = raw_html.to_lowercase().find("<head>") {
        let insert_pos = head_idx + 6;
        format!("{}{}{}", &raw_html[..insert_pos], inject_block, &raw_html[insert_pos..])
    } else if let Some(head_idx) = raw_html.to_lowercase().find("<head ") {
        if let Some(close_bracket) = raw_html[head_idx..].find('>') {
            let insert_pos = head_idx + close_bracket + 1;
            format!("{}{}{}", &raw_html[..insert_pos], inject_block, &raw_html[insert_pos..])
        } else {
            format!("{}{}", inject_block, raw_html)
        }
    } else {
        format!("{}{}", inject_block, raw_html)
    };

    Ok(WebPageResult {
        url: target_url,
        title,
        html: processed_html,
        status,
        content_type,
    })
}

#[tauri::command]
fn open_in_external_browser(_app: tauri::AppHandle, url: String) -> Result<(), String> {
    tauri_plugin_opener::open_url(&url, None::<&str>)
        .map_err(|e| format!("Cannot open external URL: {}", e))
}

#[tauri::command]
async fn mesh_browser_create_or_navigate(
    app: tauri::AppHandle,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    log_diagnostic(&format!("mesh_browser_create_or_navigate url: {}, pos: ({}, {}), size: ({}, {})", url, x, y, width, height));

    let clean_url = if !url.starts_with("http://") && !url.starts_with("https://") && !url.starts_with("file://") {
        format!("https://{}", url)
    } else {
        url
    };

    let parsed_url = Url::parse(&clean_url).map_err(|e| {
        log_diagnostic(&format!("Failed to parse URL '{}': {}", clean_url, e));
        format!("Invalid URL '{}': {}", clean_url, e)
    })?;

    if let Ok(mut geo) = BROWSER_GEOMETRY.lock() {
        *geo = Some((x, y, width, height));
    }

    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        log_diagnostic("Reusing existing browser-viewport-window");
        let _ = child_win.navigate(parsed_url);
        if let Some(main_win) = app.get_webview_window("main") {
            if let (Ok(pos), Ok(scale)) = (main_win.inner_position(), main_win.scale_factor()) {
                let logical = pos.to_logical::<f64>(scale);
                let _ = child_win.set_position(LogicalPosition::new(logical.x + x, logical.y + y));
                let _ = child_win.set_size(LogicalSize::new(width, height));
            }
        }
        let _ = child_win.show();
        let _ = child_win.set_focus();
        return Ok(());
    }

    let main_window = app.get_webview_window("main").ok_or_else(|| "Main window not found".to_string())?;
    let (pos, scale) = (
        main_window.inner_position().map_err(|e| e.to_string())?,
        main_window.scale_factor().map_err(|e| e.to_string())?,
    );
    let logical = pos.to_logical::<f64>(scale);

    let app_handle_clone = app.clone();
    let child_win = WebviewWindowBuilder::new(&app, "browser-viewport-window", WebviewUrl::External(parsed_url))
        .parent(&main_window)
        .map_err(|e| format!("Failed to set parent window: {}", e))?
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .position(logical.x + x, logical.y + y)
        .inner_size(width, height)
        .on_navigation(move |dest_url| {
            let _ = app_handle_clone.emit("mesh:browser:navigated", dest_url.as_str());
            true
        })
        .build()
        .map_err(|e| {
            log_diagnostic(&format!("Failed to build browser-viewport-window: {}", e));
            format!("Failed to build browser-viewport-window: {}", e)
        })?;

    let _ = child_win.show();
    let _ = child_win.set_focus();
    log_diagnostic("browser-viewport-window created and displayed successfully.");
    Ok(())
}

#[tauri::command]
async fn mesh_browser_resize(
    app: tauri::AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    if let Ok(mut geo) = BROWSER_GEOMETRY.lock() {
        *geo = Some((x, y, width, height));
    }
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        if let Some(main_win) = app.get_webview_window("main") {
            if let (Ok(pos), Ok(scale)) = (main_win.inner_position(), main_win.scale_factor()) {
                let logical = pos.to_logical::<f64>(scale);
                let _ = child_win.set_position(LogicalPosition::new(logical.x + x, logical.y + y));
                let _ = child_win.set_size(LogicalSize::new(width, height));
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_hide(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.hide();
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_show(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.show();
        let _ = child_win.set_focus();
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_close(app: tauri::AppHandle) -> Result<(), String> {
    if let Ok(mut geo) = BROWSER_GEOMETRY.lock() {
        *geo = None;
    }
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.close();
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_back(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.eval("window.history.back()");
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_forward(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.eval("window.history.forward()");
    }
    Ok(())
}

#[tauri::command]
async fn mesh_browser_reload(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(child_win) = app.get_webview_window("browser-viewport-window") {
        let _ = child_win.eval("window.location.reload()");
    }
    Ok(())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GitExecResult {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DivergeExecResult {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
}

/// The `diverge run` subcommands this bridge may reach. Read-only by design:
/// the console renders remote pages, so the bridge must never become a general
/// shell, and nothing listed here writes to the daemon.
const DIVERGE_READ_SUBCOMMANDS: [&str; 8] = [
    "info",
    "agents",
    "tools",
    "images",
    "providers",
    "requests",
    "events",
    "logs",
];

#[tauri::command]
async fn diverge_exec(args: Vec<String>) -> Result<DivergeExecResult, String> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        let _ = args;
        return Err(
            "Mobile security sandboxes forbid spawning the diverge CLI.".to_string(),
        );
    }

    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        if args.first().map(|s| s.as_str()) != Some("run") {
            return Err("diverge_exec runs only `diverge run …`".to_string());
        }
        match args.get(1).map(|s| s.as_str()) {
            Some(sub) if DIVERGE_READ_SUBCOMMANDS.contains(&sub) => {}
            other => {
                return Err(format!(
                    "diverge_exec refuses `diverge run {}`",
                    other.unwrap_or("")
                ))
            }
        }

        let binary = std::env::var("HOME")
            .ok()
            .map(|home| format!("{home}/.diverge/bin/diverge"))
            .filter(|path| std::path::Path::new(path).exists())
            .unwrap_or_else(|| "diverge".to_string());

        let output = std::process::Command::new(&binary)
            .args(&args)
            .output()
            .map_err(|error| format!("could not run {binary}: {error}"))?;

        Ok(DivergeExecResult {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            success: output.status.success(),
        })
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LedgerSummary {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
    pub ledger: String,
    pub pubkey: String,
}

/// Read the newest ledger under `~/.diverge-ledger` and verify it against the
/// public key beside it. No path comes from the webview: the console cannot ask
/// this command to read or verify anything it names.
#[tauri::command]
async fn ledger_summary() -> Result<LedgerSummary, String> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        return Err("Mobile security sandboxes forbid spawning the diverge-ledger CLI.".to_string());
    }

    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        let home = std::env::var("HOME").map_err(|_| "HOME is not set".to_string())?;
        let dir = std::path::PathBuf::from(&home).join(".diverge-ledger");

        let ledger = newest_ledger(&dir)?;

        let beside = ledger.with_extension("pub");
        let pubkey = if beside.exists() {
            beside
        } else {
            dir.join("ledger.pub")
        };

        let binary = [
            format!("{home}/.local/bin/diverge-ledger"),
            format!("{home}/diverge-ledger/target/release/diverge-ledger"),
        ]
        .into_iter()
        .find(|path| std::path::Path::new(path).exists())
        .unwrap_or_else(|| "diverge-ledger".to_string());

        let output = std::process::Command::new(&binary)
            .arg("verify")
            .arg(&ledger)
            .arg("--pubkey")
            .arg(&pubkey)
            .arg("--json")
            .output()
            .map_err(|error| format!("could not run {binary}: {error}"))?;

        Ok(LedgerSummary {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            success: output.status.success(),
            ledger: ledger.display().to_string(),
            pubkey: pubkey.display().to_string(),
        })
    }
}

/// The newest `.jsonl` in `dir`.
fn newest_ledger(dir: &std::path::Path) -> Result<std::path::PathBuf, String> {
    let mut newest: Option<(std::time::SystemTime, std::path::PathBuf)> = None;
    let entries = std::fs::read_dir(dir)
        .map_err(|error| format!("no ledger directory at {}: {error}", dir.display()))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let modified = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(std::time::UNIX_EPOCH);
        if newest.as_ref().map(|(t, _)| modified > *t).unwrap_or(true) {
            newest = Some((modified, path));
        }
    }
    newest
        .map(|(_, path)| path)
        .ok_or_else(|| format!("no .jsonl ledger under {}", dir.display()))
}

/// One argument the CLI will read as a value, never as a flag.
fn plain(name: &str, value: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err(format!("{name} is empty"));
    }
    if value.starts_with('-') {
        return Err(format!("{name} starts with '-', which the CLI would read as a flag"));
    }
    if value.chars().any(char::is_control) {
        return Err(format!("{name} carries a control character"));
    }
    if value.len() > 4096 {
        return Err(format!("{name} is longer than 4096 bytes"));
    }
    Ok(())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LedgerAppend {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
}

/// Sign one action into the newest ledger under `~/.diverge-ledger`, with the
/// key beside it. The ledger and the key are never named by the webview.
#[tauri::command]
async fn ledger_append(
    resource: String,
    action: String,
    participant: String,
    participant_id: String,
    consent: String,
    metadata: Option<String>,
) -> Result<LedgerAppend, String> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        let _ = (resource, action, participant, participant_id, consent, metadata);
        return Err("Mobile security sandboxes forbid spawning the diverge-ledger CLI.".to_string());
    }

    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        plain("resource", &resource)?;
        plain("action", &action)?;
        plain("participant", &participant)?;
        plain("participant_id", &participant_id)?;
        plain("consent", &consent)?;
        if let Some(text) = metadata.as_deref() {
            plain("metadata", text)?;
        }

        let home = std::env::var("HOME").map_err(|_| "HOME is not set".to_string())?;
        let dir = std::path::PathBuf::from(&home).join(".diverge-ledger");
        let ledger = newest_ledger(&dir)?;
        let key = dir.join("ledger.key");
        if !key.exists() {
            return Err(format!("no signing key at {}", key.display()));
        }

        let binary = [
            format!("{home}/.local/bin/diverge-ledger"),
            format!("{home}/diverge-ledger/target/release/diverge-ledger"),
        ]
        .into_iter()
        .find(|path| std::path::Path::new(path).exists())
        .unwrap_or_else(|| "diverge-ledger".to_string());

        let mut command = std::process::Command::new(&binary);
        command
            .arg("append")
            .arg("--ledger")
            .arg(&ledger)
            .arg("--key")
            .arg(&key)
            .arg("--resource")
            .arg(&resource)
            .arg("--action")
            .arg(&action)
            .arg("--participant")
            .arg(&participant)
            .arg("--participant-id")
            .arg(&participant_id)
            .arg("--consent")
            .arg(&consent);
        if let Some(text) = metadata.as_deref() {
            command.arg("--metadata").arg(text);
        }

        let output = command
            .output()
            .map_err(|error| format!("could not run {binary}: {error}"))?;

        Ok(LedgerAppend {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            success: output.status.success(),
        })
    }
}

#[tauri::command]
async fn git_check_installed() -> Result<String, String> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        return Err("Mobile sandboxes (iOS/Android) prohibit external process execution. Mobile Git requires compiled libgit2 or mesh companion node.".to_string());
    }

    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        use std::process::Command;
        let mut cmd = Command::new("git");
        cmd.arg("--version");
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let output = cmd.output().map_err(|e| format!("Git executable not found in PATH: {}", e))?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
        }
    }
}

#[tauri::command]
async fn git_exec(
    args: Vec<String>,
    cwd: Option<String>,
    env: Option<std::collections::HashMap<String, String>>,
) -> Result<GitExecResult, String> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        return Err("Mobile security sandboxes (iOS/Android) forbid spawning external CLI processes ('git'). Git operations on mobile require compiled libgit2 or remote workstation relay.".to_string());
    }

    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        use std::process::Command;
        let mut cmd = Command::new("git");
        cmd.args(&args);

        if let Some(ref c) = cwd {
            if !c.is_empty() {
                cmd.current_dir(c);
            }
        }

        if let Some(ref e) = env {
            for (k, v) in e {
                cmd.env(k, v);
            }
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }

        let output = cmd.output().map_err(|e| format!("Failed to execute 'git': {}", e))?;
        let exit_code = output.status.code().unwrap_or(-1);
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();

        Ok(GitExecResult {
            exit_code,
            stdout,
            stderr,
            success: output.status.success(),
        })
    }
}

#[tauri::command]
fn vault_status(state: tauri::State<'_, std::sync::Mutex<vault::Session>>) -> vault::Status {
    let session = state.lock().unwrap();
    vault::status(&session, &vault::sealed_path())
}

/// Open the sealed store. The passphrase arrives here and goes no further: it is
/// derived into a key, the key is dropped, and the answer says only whether the
/// vault is open — never the token.
#[tauri::command]
fn vault_unlock(
    passphrase: String,
    state: tauri::State<'_, std::sync::Mutex<vault::Session>>,
) -> Result<vault::Status, String> {
    let path = vault::sealed_path();
    let mut session = state.lock().unwrap();
    vault::unlock(&mut session, &path, &passphrase)?;
    Ok(vault::status(&session, &path))
}

#[tauri::command]
fn vault_lock(state: tauri::State<'_, std::sync::Mutex<vault::Session>>) -> vault::Status {
    let path = vault::sealed_path();
    let mut session = state.lock().unwrap();
    session.lock();
    vault::status(&session, &path)
}

/// Seal a token under a passphrase. This is the operator's one act with a token
/// in hand; afterwards only the passphrase can open it.
#[tauri::command]
fn vault_seal(
    token: String,
    passphrase: String,
    endpoint: String,
    label: String,
    state: tauri::State<'_, std::sync::Mutex<vault::Session>>,
) -> Result<vault::Status, String> {
    let path = vault::sealed_path();
    vault::seal(&path, &passphrase, &token, &endpoint, &label)?;
    let session = state.lock().unwrap();
    Ok(vault::status(&session, &path))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    log_diagnostic("=== run() called ===");
    let matrix_engine: matrix::ManagedMatrix = std::sync::Arc::new(matrix::MatrixEngine::new());
    let nebula_manager: nebula::ManagedNebula = std::sync::Arc::new(nebula::NebulaManager::new());

    tauri::Builder::default()
        .manage(matrix_engine)
        .manage(nebula_manager)
        .manage(std::sync::Mutex::new(vault::Session::default()))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            fs_read_dir,
            fs_read_file,
            fs_write_file,
            mesh_http_request,
            mesh_fetch_web_page,
            open_in_external_browser,
            mesh_browser_create_or_navigate,
            mesh_browser_resize,
            mesh_browser_hide,
            mesh_browser_show,
            mesh_browser_close,
            mesh_browser_back,
            mesh_browser_forward,
            mesh_browser_reload,
            git_check_installed,
            git_exec,
            diverge_exec,
            ledger_summary,
            ledger_append,
            vault_status,
            vault_unlock,
            vault_lock,
            vault_seal,
            git_sovereign::libgit2_clone,
            git_sovereign::libgit2_status,
            git_sovereign::libgit2_commit,
            git_sovereign::libgit2_push,
            git_sovereign::libgit2_version,
            matrix::matrix_test_server,
            matrix::matrix_connect,
            matrix::matrix_send_message,
            matrix::matrix_get_joined_rooms,
            nebula::nebula_version,
            nebula::nebula_generate_keypair,
            nebula::nebula_inspect_cert,
            nebula::nebula_start,
            nebula::nebula_stop,
            nebula::nebula_status,
            nebula::nebula_list_peers
        ])
        .setup(|app| {
            log_diagnostic("Tauri setup hook triggered");
            if let Some(main_win) = app.get_webview_window("main") {
                log_diagnostic("Main window acquired in setup hook.");
                let _ = main_win.show();
                let _ = main_win.set_focus();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::Moved(_) => {
                    if window.label() == "main" {
                        if let Some(child_win) = window.app_handle().get_webview_window("browser-viewport-window") {
                            if let Ok(geo_guard) = BROWSER_GEOMETRY.lock() {
                                if let Some((x, y, width, height)) = *geo_guard {
                                    if let (Ok(pos), Ok(scale)) = (window.inner_position(), window.scale_factor()) {
                                        let logical = pos.to_logical::<f64>(scale);
                                        let _ = child_win.set_position(LogicalPosition::new(logical.x + x, logical.y + y));
                                        let _ = child_win.set_size(LogicalSize::new(width, height));
                                    }
                                }
                            }
                        }
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    log_diagnostic("Main window destroyed — terminating process cleanly.");
                    std::process::exit(0);
                }
                tauri::WindowEvent::CloseRequested { .. } => {
                    log_diagnostic("Main window CloseRequested — terminating application.");
                    window.app_handle().exit(0);
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
