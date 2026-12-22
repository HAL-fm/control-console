//! The factory's sealed credential store.
//!
//! Secret zero is a passphrase, typed by the person at the console. It derives a
//! key with PBKDF2-HMAC-SHA256, that key decrypts exactly one token, and the
//! file on disk holds nothing but ciphertext. There is no key material anywhere
//! else: no file the vault can be opened with, no token in the webview, no token
//! in argv, no token in a log.
//!
//! What this buys: the token is useless on its own (it is sealed), the file is
//! useless without the passphrase, and locking drops the token from memory. What
//! it does not buy: a passphrase that is guessable, or a host whose user is
//! already compromised. Both are stated rather than papered over.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use chacha20poly1305::{
    aead::{Aead, KeyInit},
    Key, XChaCha20Poly1305, XNonce,
};
use pbkdf2::pbkdf2_hmac;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use zeroize::{Zeroize, Zeroizing};

/// Bumping this means the file cannot be read by an older build, which is the
/// honest response to changing the format.
const VERSION: u32 = 1;
const KDF: &str = "pbkdf2-hmac-sha256";
/// Deliberately slow: a passphrase is the only thing standing between a copy of
/// this file and the vault. Measured in hundreds of milliseconds, not seconds.
const ITERATIONS: u32 = 600_000;
const SALT_LEN: usize = 32;
const NONCE_LEN: usize = 24;

/// What sits on disk. Everything here is public except `ciphertext`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sealed {
    pub version: u32,
    pub kdf: String,
    pub iterations: u32,
    pub salt: String,
    pub nonce: String,
    pub ciphertext: String,
    pub sealed_at: u64,
    /// Where the vault is. Not a secret, and the UI may say it.
    pub endpoint: String,
    /// Which identity the token is, e.g. "factory". Never part of the token.
    pub label: String,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub sealed: bool,
    pub unlocked: bool,
    pub endpoint: Option<String>,
    pub label: Option<String>,
    pub sealed_at: Option<u64>,
    pub unlocked_at: Option<u64>,
    pub path: String,
}

/// The token, and only while unlocked. Dropping the session zeroes it.
#[derive(Default)]
pub struct Session {
    token: Option<Zeroizing<String>>,
    endpoint: String,
    label: String,
    unlocked_at: Option<u64>,
}

impl Session {
    pub fn lock(&mut self) {
        self.token = None;
        self.unlocked_at = None;
    }

    pub fn unlocked(&self) -> bool {
        self.token.is_some()
    }

    /// The token, for something that needs to use it right now. Nothing that
    /// serialises may call this.
    pub fn token(&self) -> Option<&str> {
        self.token.as_deref().map(|t| t.as_str())
    }

    pub fn endpoint(&self) -> &str {
        &self.endpoint
    }
}

pub fn sealed_path() -> PathBuf {
    let base = std::env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
            PathBuf::from(home).join(".config")
        });
    base.join("control-console").join("vault.sealed.json")
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn derive(passphrase: &str, salt: &[u8], iterations: u32) -> Result<[u8; 32], String> {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), salt, iterations, &mut key);
    Ok(key)
}

fn random(bytes: &mut [u8]) {
    rand::thread_rng().fill_bytes(bytes);
}

/// Write the file so that only this user can read it, and never leave a
/// half-written one behind.
fn write_private(path: &Path, body: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
    }
    let temporary = path.with_extension("sealing");
    fs::write(&temporary, body).map_err(|e| format!("{}: {e}", temporary.display()))?;
    fs::set_permissions(&temporary, fs::Permissions::from_mode(0o600))
        .map_err(|e| format!("could not make {} private: {e}", temporary.display()))?;
    fs::rename(&temporary, path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(())
}

pub fn read_meta(path: &Path) -> Option<Sealed> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

/// Sealing is the operator's one act: a token goes in, a passphrase locks it.
pub fn seal(
    path: &Path,
    passphrase: &str,
    token: &str,
    endpoint: &str,
    label: &str,
) -> Result<Sealed, String> {
    if passphrase.chars().count() < 12 {
        return Err("the passphrase must be at least 12 characters".into());
    }
    if token.trim().is_empty() {
        return Err("the token is empty".into());
    }

    let mut salt = [0u8; SALT_LEN];
    let mut nonce = [0u8; NONCE_LEN];
    random(&mut salt);
    random(&mut nonce);

    let mut key = derive(passphrase, &salt, ITERATIONS)?;
    let plaintext = Zeroizing::new(
        serde_json::json!({ "token": token.trim() })
            .to_string()
            .into_bytes(),
    );

    let cipher = XChaCha20Poly1305::new(Key::from_slice(&key));
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce), plaintext.as_ref())
        .map_err(|_| "could not seal the token".to_string())?;
    key.zeroize();

    let sealed = Sealed {
        version: VERSION,
        kdf: KDF.to_string(),
        iterations: ITERATIONS,
        salt: B64.encode(salt),
        nonce: B64.encode(nonce),
        ciphertext: B64.encode(&ciphertext),
        sealed_at: now(),
        endpoint: endpoint.trim().to_string(),
        label: label.trim().to_string(),
    };

    let body = serde_json::to_string_pretty(&sealed).map_err(|e| e.to_string())?;
    write_private(path, &body)?;
    Ok(sealed)
}

/// Open the store. Wrong passphrase and tampered file are different errors to a
/// person, and the same refusal to the cipher.
pub fn unseal(path: &Path, passphrase: &str) -> Result<(Sealed, Zeroizing<String>), String> {
    let text = fs::read_to_string(path).map_err(|_| {
        format!(
            "no sealed vault at {} — seal a token first",
            path.display()
        )
    })?;
    let sealed: Sealed =
        serde_json::from_str(&text).map_err(|e| format!("the sealed vault does not read: {e}"))?;

    if sealed.version != VERSION {
        return Err(format!(
            "the sealed vault is version {}, this build reads {VERSION}",
            sealed.version
        ));
    }
    if sealed.kdf != KDF {
        return Err(format!("unknown kdf {}", sealed.kdf));
    }

    let salt = B64
        .decode(&sealed.salt)
        .map_err(|_| "the sealed vault's salt is not base64".to_string())?;
    let nonce = B64
        .decode(&sealed.nonce)
        .map_err(|_| "the sealed vault's nonce is not base64".to_string())?;
    let ciphertext = B64
        .decode(&sealed.ciphertext)
        .map_err(|_| "the sealed vault's ciphertext is not base64".to_string())?;

    let mut key = derive(passphrase, &salt, sealed.iterations)?;
    let cipher = XChaCha20Poly1305::new(Key::from_slice(&key));
    let opened = cipher
        .decrypt(XNonce::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|_| "that passphrase does not open this vault".to_string())?;
    key.zeroize();

    let opened = Zeroizing::new(opened);
    let parsed: serde_json::Value = serde_json::from_slice(opened.as_ref())
        .map_err(|_| "the vault opened, but its contents are not JSON".to_string())?;
    let token = parsed
        .get("token")
        .and_then(|t| t.as_str())
        .ok_or("the vault opened, but holds no token")?;

    Ok((sealed, Zeroizing::new(token.to_string())))
}

/// Open the store and keep the token for this session only.
pub fn unlock(session: &mut Session, path: &Path, passphrase: &str) -> Result<(), String> {
    let (sealed, token) = unseal(path, passphrase)?;
    session.token = Some(token);
    session.endpoint = sealed.endpoint;
    session.label = sealed.label;
    session.unlocked_at = Some(now());
    Ok(())
}

pub fn status(session: &Session, path: &Path) -> Status {
    let meta = read_meta(path);
    Status {
        sealed: meta.is_some(),
        unlocked: session.unlocked(),
        endpoint: meta
            .as_ref()
            .map(|m| m.endpoint.clone())
            .or_else(|| Some(session.endpoint.clone()).filter(|e| !e.is_empty())),
        label: meta
            .as_ref()
            .map(|m| m.label.clone())
            .or_else(|| Some(session.label.clone()).filter(|l| !l.is_empty())),
        sealed_at: meta.as_ref().map(|m| m.sealed_at),
        unlocked_at: session.unlocked_at,
        path: path.display().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vault-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir.join("vault.sealed.json")
    }

    const PASS: &str = "correct horse battery staple";

    #[test]
    fn a_token_is_sealed_and_opens_with_its_passphrase() {
        let path = scratch("round-trip");
        let sealed = seal(&path, PASS, "s.factory-token", "http://127.0.0.1:8200", "factory").unwrap();
        assert_eq!(sealed.version, VERSION);
        assert_eq!(sealed.iterations, ITERATIONS);

        let (meta, token) = unseal(&path, PASS).unwrap();
        assert_eq!(token.as_str(), "s.factory-token");
        assert_eq!(meta.label, "factory");
        assert_eq!(meta.endpoint, "http://127.0.0.1:8200");
    }

    #[test]
    fn the_file_holds_no_token_and_no_key() {
        let path = scratch("no-plaintext");
        seal(&path, PASS, "s.do-not-leak-me", "http://127.0.0.1:8200", "factory").unwrap();
        let body = fs::read_to_string(&path).unwrap();
        assert!(!body.contains("do-not-leak-me"), "the token is in the file");
        assert!(!body.contains(PASS), "the passphrase is in the file");
        assert!(body.contains("ciphertext"));
    }

    #[test]
    fn the_file_is_readable_only_by_its_owner() {
        let path = scratch("mode");
        seal(&path, PASS, "s.token", "http://127.0.0.1:8200", "factory").unwrap();
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "mode was {mode:o}");
    }

    #[test]
    fn a_wrong_passphrase_says_so_and_opens_nothing() {
        let path = scratch("wrong-pass");
        seal(&path, PASS, "s.token", "http://127.0.0.1:8200", "factory").unwrap();
        let error = unseal(&path, "correct horse battery stapl").unwrap_err();
        assert!(error.contains("passphrase"), "error was {error}");
    }

    #[test]
    fn a_tampered_ciphertext_is_refused() {
        let path = scratch("tamper");
        let sealed = seal(&path, PASS, "s.token", "http://127.0.0.1:8200", "factory").unwrap();
        let mut bytes = B64.decode(&sealed.ciphertext).unwrap();
        bytes[0] ^= 0xff;
        let mut forged = sealed.clone();
        forged.ciphertext = B64.encode(&bytes);
        fs::write(&path, serde_json::to_string(&forged).unwrap()).unwrap();
        assert!(unseal(&path, PASS).is_err(), "a flipped bit still opened");
    }

    #[test]
    fn a_short_passphrase_is_refused_at_seal_time() {
        let path = scratch("short");
        let error = seal(&path, "short", "s.token", "http://127.0.0.1:8200", "factory").unwrap_err();
        assert!(error.contains("12"), "error was {error}");
        assert!(!path.exists(), "a refused seal still wrote a file");
    }

    #[test]
    fn unlocking_keeps_the_token_only_until_locked() {
        let path = scratch("session");
        seal(&path, PASS, "s.session-token", "http://127.0.0.1:8200", "factory").unwrap();
        let mut session = Session::default();
        assert!(!session.unlocked());
        unlock(&mut session, &path, PASS).unwrap();
        assert!(session.unlocked());
        assert_eq!(session.token(), Some("s.session-token"));
        let before = status(&session, &path);
        assert!(before.sealed && before.unlocked);
        session.lock();
        assert!(!session.unlocked());
        assert_eq!(session.token(), None);
        assert!(!status(&session, &path).unlocked);
    }

    #[test]
    fn the_status_never_carries_the_token() {
        let path = scratch("status-shape");
        seal(&path, PASS, "s.never-in-status", "http://127.0.0.1:8200", "factory").unwrap();
        let mut session = Session::default();
        unlock(&mut session, &path, PASS).unwrap();
        let encoded = serde_json::to_string(&status(&session, &path)).unwrap();
        assert!(!encoded.contains("never-in-status"));
        assert!(!encoded.contains("token"));
    }
}
