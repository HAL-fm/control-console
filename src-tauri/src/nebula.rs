/**
 * Sovereign Nebula Overlay Mesh Controller for Mesh Browser.
 * Integrates an authentic slackhq/nebula overlay mesh client compiled in Go
 * directly into the Tauri desktop runtime.
 */

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct OverlayNodeConfig {
    pub network_name: String,
    pub ca_cert_pem: String,
    pub node_cert_pem: String,
    pub node_key_pem: String,
    #[serde(default)]
    pub lighthouses: Vec<String>,
    #[serde(default)]
    pub static_hosts: HashMap<String, String>,
    #[serde(default)]
    pub listen_port: i32,
    #[serde(default)]
    pub dev_name: String,
    #[serde(default)]
    pub punchy: bool,
    #[serde(default)]
    pub drop_local_multicast: bool,
    #[serde(default)]
    pub raw_yaml: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct OverlayStatus {
    pub state: String, // "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR"
    #[serde(default)]
    pub overlay_ip: String,
    #[serde(default)]
    pub node_name: String,
    #[serde(default)]
    pub network_name: String,
    #[serde(default)]
    pub groups: Vec<String>,
    #[serde(default)]
    pub uptime_sec: i64,
    #[serde(default)]
    pub peer_count: usize,
    #[serde(default)]
    pub tx_bytes: i64,
    #[serde(default)]
    pub rx_bytes: i64,
    #[serde(default)]
    pub error_message: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct OverlayPeerInfo {
    pub overlay_ip: String,
    pub remote_addr: String,
    pub direct_punch: bool,
    pub latency_ms: f64,
    pub last_seen: String,
    pub cert_name: String,
    pub cert_groups: Vec<String>,
    pub tx_bytes: i64,
    pub rx_bytes: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NebulaKeypair {
    pub public_key: String,
    pub private_key: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NebulaCertInfo {
    pub name: String,
    pub ip: String,
    pub groups: Vec<String>,
    pub is_ca: bool,
    pub not_before: String,
    pub not_after: String,
    pub issuer: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct JsonRpcRequest<T> {
    id: String,
    action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    params: Option<T>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct JsonRpcResponse<T> {
    id: String,
    success: bool,
    data: Option<T>,
    error: Option<String>,
}

struct ActiveNebulaProcess {
    child: Child,
    stdin: ChildStdin,
    reader: BufReader<ChildStdout>,
}

pub struct NebulaManager {
    active_proc: Mutex<Option<ActiveNebulaProcess>>,
    last_known_status: Mutex<OverlayStatus>,
}

impl NebulaManager {
    pub fn new() -> Self {
        Self {
            active_proc: Mutex::new(None),
            last_known_status: Mutex::new(OverlayStatus {
                state: "DISCONNECTED".to_string(),
                overlay_ip: String::new(),
                node_name: String::new(),
                network_name: String::new(),
                groups: Vec::new(),
                uptime_sec: 0,
                peer_count: 0,
                tx_bytes: 0,
                rx_bytes: 0,
                error_message: None,
            }),
        }
    }
}

pub type ManagedNebula = std::sync::Arc<NebulaManager>;

/// Discovers the compiled Go `nebula-client` binary in production or development environments.
pub fn find_nebula_binary() -> Result<PathBuf, String> {
    let binary_name = if cfg!(target_os = "windows") {
        "nebula-client.exe"
    } else {
        "nebula-client"
    };

    let mut candidate_paths = Vec::new();

    // 1. Next to current running executable
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            candidate_paths.push(parent.join(binary_name));
            candidate_paths.push(parent.join("binaries").join(binary_name));
        }
    }

    // 2. Relative to working directory
    candidate_paths.push(PathBuf::from("binaries").join(binary_name));
    candidate_paths.push(PathBuf::from("src-tauri").join("binaries").join(binary_name));
    candidate_paths.push(PathBuf::from("..").join("src-tauri").join("binaries").join(binary_name));
    candidate_paths.push(PathBuf::from(binary_name));

    for p in candidate_paths {
        if p.exists() && p.is_file() {
            return Ok(p);
        }
    }

    Err(format!(
        "Nebula overlay client binary ('{}') not found. Ensure Go sidecar has compiled into binaries/.",
        binary_name
    ))
}

fn create_nebula_command(bin_path: &Path) -> Command {
    let mut cmd = Command::new(bin_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Executes a one-shot JSON-RPC transaction against the Go binary.
fn run_oneshot_rpc<T: Serialize, R: for<'de> Deserialize<'de>>(
    action: &str,
    params: Option<T>,
) -> Result<R, String> {
    let bin_path = find_nebula_binary()?;
    let mut cmd = create_nebula_command(&bin_path);
    cmd.arg("--mode=stdio")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn nebula binary: {}", e))?;

    let req = JsonRpcRequest {
        id: "oneshot".to_string(),
        action: action.to_string(),
        params,
    };
    let req_json = serde_json::to_string(&req).map_err(|e| e.to_string())?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = writeln!(stdin, "{}", req_json);
        let _ = stdin.flush();
    }

    let stdout = child.stdout.take().ok_or_else(|| "Failed to capture stdout".to_string())?;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    reader.read_line(&mut line).map_err(|e| e.to_string())?;

    let _ = child.kill();
    let _ = child.wait();

    if line.trim().is_empty() {
        return Err("Empty response received from Nebula engine".to_string());
    }

    let resp: JsonRpcResponse<R> = serde_json::from_str(&line)
        .map_err(|e| format!("Malformed JSON from Nebula binary ({}): {}", line.trim(), e))?;

    if resp.success {
        resp.data.ok_or_else(|| "Success response missing data payload".to_string())
    } else {
        Err(resp.error.unwrap_or_else(|| "Unknown Nebula error".to_string()))
    }
}

// ---------------- TAURI COMMANDS ----------------

#[tauri::command]
pub async fn nebula_version() -> Result<String, String> {
    let bin_path = find_nebula_binary()?;
    let mut cmd = create_nebula_command(&bin_path);
    cmd.arg("--mode=version");

    let out = cmd.output().map_err(|e| format!("Failed to run nebula version check: {}", e))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[tauri::command]
pub async fn nebula_generate_keypair() -> Result<NebulaKeypair, String> {
    run_oneshot_rpc::<(), NebulaKeypair>("generate_keypair", None)
}

#[tauri::command]
pub async fn nebula_inspect_cert(cert_pem: String) -> Result<NebulaCertInfo, String> {
    let mut params = HashMap::new();
    params.insert("cert_pem", cert_pem);
    run_oneshot_rpc("inspect_cert", Some(params))
}

#[tauri::command]
pub async fn nebula_start(
    manager: tauri::State<'_, ManagedNebula>,
    config: OverlayNodeConfig,
) -> Result<String, String> {
    let mut proc_guard = manager.active_proc.lock().map_err(|e| e.to_string())?;

    if proc_guard.is_some() {
        return Err("Nebula overlay node is already running in this browser session.".to_string());
    }

    let bin_path = find_nebula_binary()?;
    let mut cmd = create_nebula_command(&bin_path);
    cmd.arg("--mode=stdio")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn nebula process: {}", e))?;
    let mut stdin = child.stdin.take().ok_or_else(|| "Failed to acquire stdin pipe".to_string())?;
    let stdout = child.stdout.take().ok_or_else(|| "Failed to acquire stdout pipe".to_string())?;
    let mut reader = BufReader::new(stdout);

    // Send start command
    let req = JsonRpcRequest {
        id: "start-req".to_string(),
        action: "start".to_string(),
        params: Some(config),
    };
    let req_str = serde_json::to_string(&req).map_err(|e| e.to_string())?;
    writeln!(stdin, "{}", req_str).map_err(|e| format!("Failed to write to nebula process: {}", e))?;
    stdin.flush().map_err(|e| e.to_string())?;

    let mut resp_line = String::new();
    reader.read_line(&mut resp_line).map_err(|e| format!("Failed reading start reply: {}", e))?;

    let resp: JsonRpcResponse<String> = serde_json::from_str(&resp_line)
        .map_err(|e| format!("Invalid JSON from nebula start: {} ({})", resp_line, e))?;

    if !resp.success {
        let _ = child.kill();
        return Err(resp.error.unwrap_or_else(|| "Failed to start nebula overlay".to_string()));
    }

    *proc_guard = Some(ActiveNebulaProcess {
        child,
        stdin,
        reader,
    });

    if let Ok(mut st) = manager.last_known_status.lock() {
        st.state = "CONNECTED".to_string();
    }

    Ok("Nebula mesh overlay started successfully.".to_string())
}

#[tauri::command]
pub async fn nebula_stop(manager: tauri::State<'_, ManagedNebula>) -> Result<String, String> {
    let mut proc_guard = manager.active_proc.lock().map_err(|e| e.to_string())?;

    if let Some(mut active) = proc_guard.take() {
        let req = JsonRpcRequest::<()> {
            id: "stop-req".to_string(),
            action: "stop".to_string(),
            params: None,
        };
        if let Ok(req_str) = serde_json::to_string(&req) {
            let _ = writeln!(active.stdin, "{}", req_str);
            let _ = active.stdin.flush();
        }

        // Give process a moment to cleanly close TUN and tear down cryptographic tunnels
        std::thread::sleep(std::time::Duration::from_millis(300));
        let _ = active.child.kill();
        let _ = active.child.wait();

        if let Ok(mut st) = manager.last_known_status.lock() {
            st.state = "DISCONNECTED".to_string();
        }

        Ok("Nebula overlay node stopped.".to_string())
    } else {
        Ok("Nebula overlay node was not running.".to_string())
    }
}

#[tauri::command]
pub async fn nebula_status(
    manager: tauri::State<'_, ManagedNebula>,
) -> Result<OverlayStatus, String> {
    let mut proc_guard = manager.active_proc.lock().map_err(|e| e.to_string())?;

    if let Some(ref mut active) = *proc_guard {
        // Check if child is still running
        match active.child.try_wait() {
            Ok(Some(status)) => {
                // Child has exited
                *proc_guard = None;
                if let Ok(mut st) = manager.last_known_status.lock() {
                    st.state = "DISCONNECTED".to_string();
                    st.error_message = Some(format!("Process exited with status {:?}", status));
                    return Ok(st.clone());
                }
            }
            Ok(None) => {
                // Send status request
                let req = JsonRpcRequest::<()> {
                    id: "status-req".to_string(),
                    action: "status".to_string(),
                    params: None,
                };
                if let Ok(req_str) = serde_json::to_string(&req) {
                    if writeln!(active.stdin, "{}", req_str).is_ok() && active.stdin.flush().is_ok() {
                        let mut line = String::new();
                        if active.reader.read_line(&mut line).is_ok() && !line.trim().is_empty() {
                            if let Ok(resp) = serde_json::from_str::<JsonRpcResponse<OverlayStatus>>(&line) {
                                if resp.success {
                                    if let Some(st) = resp.data {
                                        if let Ok(mut cached) = manager.last_known_status.lock() {
                                            *cached = st.clone();
                                        }
                                        return Ok(st);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Err(_) => {}
        }
    }

    if let Ok(st) = manager.last_known_status.lock() {
        Ok(st.clone())
    } else {
        Ok(OverlayStatus {
            state: "DISCONNECTED".to_string(),
            overlay_ip: String::new(),
            node_name: String::new(),
            network_name: String::new(),
            groups: Vec::new(),
            uptime_sec: 0,
            peer_count: 0,
            tx_bytes: 0,
            rx_bytes: 0,
            error_message: None,
        })
    }
}

#[tauri::command]
pub async fn nebula_list_peers(
    manager: tauri::State<'_, ManagedNebula>,
) -> Result<Vec<OverlayPeerInfo>, String> {
    let mut proc_guard = manager.active_proc.lock().map_err(|e| e.to_string())?;

    if let Some(ref mut active) = *proc_guard {
        let req = JsonRpcRequest::<()> {
            id: "peers-req".to_string(),
            action: "list_peers".to_string(),
            params: None,
        };
        if let Ok(req_str) = serde_json::to_string(&req) {
            if writeln!(active.stdin, "{}", req_str).is_ok() && active.stdin.flush().is_ok() {
                let mut line = String::new();
                if active.reader.read_line(&mut line).is_ok() && !line.trim().is_empty() {
                    if let Ok(resp) = serde_json::from_str::<JsonRpcResponse<Vec<OverlayPeerInfo>>>(&line) {
                        if resp.success {
                            return Ok(resp.data.unwrap_or_default());
                        }
                    }
                }
            }
        }
    }

    Ok(Vec::new())
}
