use std::path::Path;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=nebula-go/main.go");

    let bin_dir = Path::new("binaries");
    if !bin_dir.exists() {
        let _ = std::fs::create_dir_all(bin_dir);
    }

    let bin_name = if cfg!(target_os = "windows") {
        "nebula-client.exe"
    } else {
        "nebula-client"
    };

    let target_bin = bin_dir.join(bin_name);

    // If binary does not exist, or source changed, compile Go client
    let mut go_candidates = vec!["go".to_string()];
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let go_path = format!("{}\\Programs\\go\\bin\\go.exe", local_app_data);
        go_candidates.insert(0, go_path);
    }

    for go_cmd in go_candidates {
        let status = Command::new(&go_cmd)
            .args(&[
                "build",
                "-ldflags=-s -w",
                "-o",
                &target_bin.to_string_lossy(),
                ".",
            ])
            .current_dir("nebula-go")
            .status();

        if let Ok(st) = status {
            if st.success() {
                break;
            }
        }
    }

    if let Ok(out_dir) = std::env::var("OUT_DIR") {
        if let Some(target_dir) = Path::new(&out_dir).ancestors().nth(3) {
            let dest = target_dir.join(bin_name);
            let _ = std::fs::copy(&target_bin, dest);
        }
    }

    tauri_build::build();
}
