/**
 * Sovereign In-Process Git Engine for Mesh Browser.
 * Bakes libgit2 directly into the compiled native binary, eliminating any dependency
 * on host CLI binaries (/usr/bin/git or git.exe) and providing zero-dependency Git
 * operations across Windows, macOS, Linux, iOS, and Android.
 */

use git2::{build::RepoBuilder, Cred, FetchOptions, IndexAddOption, PushOptions, RemoteCallbacks, Repository, StatusOptions};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SovereignGitStatus {
    pub branch: String,
    pub is_clean: bool,
    pub staged: Vec<String>,
    pub modified: Vec<String>,
    pub untracked: Vec<String>,
    pub head_hash: Option<String>,
    pub head_message: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SovereignGitResult {
    pub success: bool,
    pub message: String,
    pub stdout: String,
    pub stderr: String,
}

fn make_remote_callbacks<'a>(
    username: Option<String>,
    token: Option<String>,
    ssh_key_path: Option<String>,
) -> RemoteCallbacks<'a> {
    let mut callbacks = RemoteCallbacks::new();

    callbacks.credentials(move |_url, username_from_url, allowed_types| {
        let user = username.as_deref().or(username_from_url).unwrap_or("git");

        if allowed_types.contains(git2::CredentialType::USER_PASS_PLAINTEXT) {
            if let Some(ref tok) = token {
                return Cred::userpass_plaintext(user, tok);
            }
        }

        if allowed_types.contains(git2::CredentialType::SSH_KEY) {
            if let Some(ref key_path) = ssh_key_path {
                return Cred::ssh_key(user, None, Path::new(key_path), None);
            }
        }

        if allowed_types.contains(git2::CredentialType::DEFAULT) {
            return Cred::default();
        }

        Cred::default()
    });

    callbacks.certificate_check(|_cert, _host| {
        // Allow self-hosted homelab (Forgejo, Gitea) and public remotes
        Ok(git2::CertificateCheckStatus::CertificateOk)
    });

    callbacks
}

/// Clones a remote Git repository directly in-process via baked libgit2.
#[tauri::command]
pub async fn libgit2_clone(
    url: String,
    target_path: String,
    username: Option<String>,
    token: Option<String>,
    ssh_key_path: Option<String>,
) -> Result<SovereignGitResult, String> {
    tokio::task::spawn_blocking(move || {
        let mut fetch_opts = FetchOptions::new();
        let callbacks = make_remote_callbacks(username, token, ssh_key_path);
        fetch_opts.remote_callbacks(callbacks);

        let mut builder = RepoBuilder::new();
        builder.fetch_options(fetch_opts);

        crate::log_diagnostic(&format!("libgit2_clone requested: url='{}', target_path='{}'", url, target_path));

        let path = Path::new(&target_path);
        match builder.clone(&url, path) {
            Ok(repo) => {
                let head = repo.head().ok().and_then(|h| h.shorthand().map(|s| s.to_string())).unwrap_or_else(|| "main".to_string());
                crate::log_diagnostic(&format!("libgit2_clone SUCCESS: {} -> {} (branch: {})", url, target_path, head));
                Ok(SovereignGitResult {
                    success: true,
                    message: format!("Successfully cloned {} into {} on branch '{}'", url, target_path, head),
                    stdout: format!("Cloned [libgit2 in-process] -> {}", target_path),
                    stderr: String::new(),
                })
            }
            Err(e) => {
                crate::log_diagnostic(&format!("libgit2_clone FAILED: {} -> {}: {}", url, target_path, e));
                Err(format!("libgit2 clone error: {}", e))
            }
        }
    })
    .await
    .map_err(|e| format!("Task execution failed: {}", e))?
}

/// Retrieves repository status directly in-process via baked libgit2.
#[tauri::command]
pub async fn libgit2_status(repo_path: String) -> Result<SovereignGitStatus, String> {
    tokio::task::spawn_blocking(move || {
        let repo = Repository::open(&repo_path).map_err(|e| format!("Cannot open repo at {}: {}", repo_path, e))?;

        let head = repo.head().ok();
        let branch = head
            .as_ref()
            .and_then(|h| h.shorthand())
            .unwrap_or("HEAD (detached)")
            .to_string();

        let head_commit = head.as_ref().and_then(|h| h.peel_to_commit().ok());
        let head_hash = head_commit.as_ref().map(|c| c.id().to_string());
        let head_message = head_commit.as_ref().and_then(|c| c.message().map(|m| m.trim().to_string()));

        let mut opts = StatusOptions::new();
        opts.include_untracked(true);
        opts.recurse_untracked_dirs(true);

        let statuses = repo.statuses(Some(&mut opts)).map_err(|e| format!("Status read error: {}", e))?;

        let mut staged = Vec::new();
        let mut modified = Vec::new();
        let mut untracked = Vec::new();

        for entry in statuses.iter() {
            let path = entry.path().unwrap_or("unknown").to_string();
            let s = entry.status();

            if s.is_index_new() || s.is_index_modified() || s.is_index_deleted() || s.is_index_renamed() {
                staged.push(path.clone());
            }
            if s.is_wt_modified() || s.is_wt_deleted() || s.is_wt_renamed() {
                modified.push(path.clone());
            }
            if s.is_wt_new() {
                untracked.push(path);
            }
        }

        let is_clean = staged.is_empty() && modified.is_empty() && untracked.is_empty();

        Ok(SovereignGitStatus {
            branch,
            is_clean,
            staged,
            modified,
            untracked,
            head_hash,
            head_message,
        })
    })
    .await
    .map_err(|e| format!("Task execution failed: {}", e))?
}

/// Creates a commit directly in-process via baked libgit2.
#[tauri::command]
pub async fn libgit2_commit(
    repo_path: String,
    message: String,
    author_name: String,
    author_email: String,
) -> Result<SovereignGitResult, String> {
    tokio::task::spawn_blocking(move || {
        let repo = Repository::open(&repo_path).map_err(|e| format!("Cannot open repo: {}", e))?;
        let mut index = repo.index().map_err(|e| format!("Index read error: {}", e))?;

        index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None).map_err(|e| format!("Index add error: {}", e))?;
        index.write().map_err(|e| format!("Index write error: {}", e))?;

        let tree_id = index.write_tree().map_err(|e| format!("Tree write error: {}", e))?;
        let tree = repo.find_tree(tree_id).map_err(|e| format!("Tree find error: {}", e))?;

        let signature = git2::Signature::now(&author_name, &author_email)
            .map_err(|e| format!("Failed to create commit signature: {}", e))?;

        let parent_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        let parents: Vec<&git2::Commit> = match parent_commit.as_ref() {
            Some(p) => vec![p],
            None => vec![],
        };

        let commit_oid = repo
            .commit(Some("HEAD"), &signature, &signature, &message, &tree, &parents)
            .map_err(|e| format!("Commit failed: {}", e))?;

        Ok(SovereignGitResult {
            success: true,
            message: format!("Committed {}", commit_oid),
            stdout: format!("[libgit2 {}] {}", commit_oid, message),
            stderr: String::new(),
        })
    })
    .await
    .map_err(|e| format!("Task execution failed: {}", e))?
}

/// Pushes commits to a remote directly in-process via baked libgit2.
#[tauri::command]
pub async fn libgit2_push(
    repo_path: String,
    remote_name: Option<String>,
    branch: Option<String>,
    username: Option<String>,
    token: Option<String>,
    ssh_key_path: Option<String>,
) -> Result<SovereignGitResult, String> {
    tokio::task::spawn_blocking(move || {
        let repo = Repository::open(&repo_path).map_err(|e| format!("Cannot open repo: {}", e))?;
        let remote_str = remote_name.unwrap_or_else(|| "origin".to_string());
        let mut remote = repo.find_remote(&remote_str).map_err(|e| format!("Remote '{}' not found: {}", remote_str, e))?;

        let mut push_opts = PushOptions::new();
        let callbacks = make_remote_callbacks(username, token, ssh_key_path);
        push_opts.remote_callbacks(callbacks);

        let branch_ref = branch
            .map(|b| format!("refs/heads/{}:refs/heads/{}", b, b))
            .unwrap_or_else(|| "refs/heads/main:refs/heads/main".to_string());

        remote
            .push(&[&branch_ref], Some(&mut push_opts))
            .map_err(|e| format!("Push failed: {}", e))?;

        Ok(SovereignGitResult {
            success: true,
            message: format!("Successfully pushed to remote '{}' on {}", remote_str, branch_ref),
            stdout: format!("Pushed [libgit2 in-process] -> {}", remote_str),
            stderr: String::new(),
        })
    })
    .await
    .map_err(|e| format!("Task execution failed: {}", e))?
}

/// Returns the embedded libgit2 version built into this executable.
#[tauri::command]
pub fn libgit2_version() -> String {
    let (major, minor, rev) = git2::Version::get().libgit2_version();
    format!("libgit2 v{}.{}.{} (Baked In-Process Sovereign Substrate)", major, minor, rev)
}
