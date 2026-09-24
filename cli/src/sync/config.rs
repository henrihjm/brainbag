//! brainbag-owned sync configuration: `~/.config/brainbag/config.toml`.
//!
//! The sync engine keeps everything it owns outside the store (spec: config
//! and state outside the store); this file is its single config surface,
//! written by `sync init` and edited by hand. A missing file yields
//! defaults; malformed or invalid values are errors — never silently
//! corrected. Unknown keys are tolerated so newer configs stay readable by
//! older binaries.

use std::fmt;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::paths::{expand_home, ExpandError};

/// The canonical default store location (spec).
pub(crate) const DEFAULT_STORE_PATH: &str = "~/basic-memory";

/// Default seconds between daemon cycles (spec example).
pub(crate) const DEFAULT_INTERVAL_SECONDS: u64 = 300;

/// The single synced branch (spec: single-branch rebase model).
pub(crate) const DEFAULT_BRANCH: &str = "main";

/// Generated/binary paths never committed (spec ignore list).
pub(crate) const DEFAULT_IGNORE: &[&str] = &[
    ".DS_Store",
    "*.db",
    "*.sqlite*",
    "*.sqlite3*",
    ".basic-memory*/",
    "*.tmp",
];

/// Validated sync configuration.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SyncConfig {
    /// Store root, with `~` expanded to $HOME.
    pub store_path: PathBuf,
    /// Private remote URL, if one is wired (None until `sync init`).
    pub remote: Option<String>,
    /// Seconds between daemon cycles.
    pub interval_seconds: u64,
    /// The single synced branch.
    pub branch: String,
    /// Generated/binary paths never committed.
    pub ignore: Vec<String>,
    /// Repo-local git identity for sync commits, if set.
    pub identity: Option<Identity>,
}

/// Repo-local git identity used for sync commits.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Identity {
    pub name: String,
    pub email: String,
}

/// Config failures, distinguished so the CLI can say what to fix.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ConfigError {
    /// $HOME is unset, so the default config path cannot resolve.
    NoHome,
    /// The file exists but could not be read.
    Io(String),
    /// The file is not valid TOML, or does not match the config schema.
    Parse(String),
    /// The file parsed but a value is invalid.
    Invalid(String),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoHome => {
                f.write_str("$HOME is unset or empty; cannot locate the brainbag config")
            }
            Self::Io(message) => f.write_str(message),
            Self::Parse(message) => f.write_str(message),
            Self::Invalid(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for ConfigError {}

/// The config file's home: `~/.config/brainbag/config.toml`.
pub(crate) fn config_path() -> Result<PathBuf, ConfigError> {
    match super::paths::home_dir() {
        Ok(home) => Ok(home.join(".config/brainbag/config.toml")),
        Err(ExpandError::NoHome) => Err(ConfigError::NoHome),
        Err(ExpandError::Unsupported(_)) => unreachable!("home_dir never returns Unsupported"),
    }
}

/// Loads and validates the config at its default location. The bool reports
/// that the file was missing and defaults were applied — callers use it to
/// keep provenance honest (a defaulted store path is not "the config's").
pub(crate) fn load() -> Result<(SyncConfig, bool), ConfigError> {
    load_from(&config_path()?)
}

/// `load()` against an explicit path (tests inject a temp file).
pub(crate) fn load_from(path: &Path) -> Result<(SyncConfig, bool), ConfigError> {
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return default_config().map(|config| (config, true));
        }
        Err(error) => {
            return Err(ConfigError::Io(format!(
                "cannot read {}: {error}",
                path.display()
            )));
        }
    };
    let file: ConfigFile = toml::from_str(&raw).map_err(|error| {
        ConfigError::Parse(format!(
            "{} is not valid sync config: {error}",
            path.display()
        ))
    })?;
    validate(file).map(|config| (config, false))
}

/// The defaults, validated (the spec's annotated example, minus the remote).
fn default_config() -> Result<SyncConfig, ConfigError> {
    validate(ConfigFile::default())
}

/// The config file as written — raw strings, `~` unexpanded.
#[derive(Debug, Deserialize)]
#[serde(default)]
struct ConfigFile {
    store_path: String,
    remote: Option<String>,
    interval_seconds: u64,
    branch: String,
    sync: SyncSection,
    identity: Option<IdentitySection>,
}

impl Default for ConfigFile {
    fn default() -> Self {
        Self {
            store_path: DEFAULT_STORE_PATH.to_string(),
            remote: None,
            interval_seconds: DEFAULT_INTERVAL_SECONDS,
            branch: DEFAULT_BRANCH.to_string(),
            sync: SyncSection::default(),
            identity: None,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(default)]
struct SyncSection {
    ignore: Vec<String>,
}

impl Default for SyncSection {
    fn default() -> Self {
        Self {
            ignore: DEFAULT_IGNORE
                .iter()
                .map(|pattern| pattern.to_string())
                .collect(),
        }
    }
}

#[derive(Debug, Deserialize)]
struct IdentitySection {
    name: String,
    email: String,
}

/// Parses-and-checks: raw file → validated config.
fn validate(file: ConfigFile) -> Result<SyncConfig, ConfigError> {
    let store_path = validate_store_path(&file.store_path)?;
    let remote = match file.remote.as_deref() {
        None => None,
        Some(remote) => Some(validate_remote(remote)?),
    };
    if file.interval_seconds == 0 {
        return Err(ConfigError::Invalid(
            "interval_seconds must be at least 1".to_string(),
        ));
    }
    let branch = validate_branch(&file.branch)?;
    let identity = match file.identity {
        None => None,
        Some(section) => Some(validate_identity(section)?),
    };
    Ok(SyncConfig {
        store_path,
        remote,
        interval_seconds: file.interval_seconds,
        branch,
        ignore: file.sync.ignore,
        identity,
    })
}

/// Non-empty, `~`-expanded; a `~` path without $HOME is invalid config.
fn validate_store_path(raw: &str) -> Result<PathBuf, ConfigError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ConfigError::Invalid(
            "store_path must not be empty".to_string(),
        ));
    }
    expand_home(trimmed).map_err(|error| ConfigError::Invalid(error.to_string()))
}

/// Non-empty, whitespace-free; a `://` scheme must be a git transport.
/// scp-style remotes (`user@host:path`) and local paths are left to git.
fn validate_remote(raw: &str) -> Result<String, ConfigError> {
    let remote = raw.trim();
    if remote.is_empty() {
        return Err(ConfigError::Invalid("remote must not be empty".to_string()));
    }
    if remote.chars().any(char::is_whitespace) {
        return Err(ConfigError::Invalid(
            "remote must not contain whitespace".to_string(),
        ));
    }
    if let Some((scheme, _)) = remote.split_once("://") {
        if !matches!(scheme, "https" | "http" | "ssh" | "git" | "file") {
            return Err(ConfigError::Invalid(format!(
                "remote scheme {scheme:?} is not a git transport (expected https, http, ssh, git, or file)"
            )));
        }
    }
    Ok(remote.to_string())
}

/// Non-empty branch name without whitespace (deep ref-name validation is
/// git's job at bootstrap time).
fn validate_branch(raw: &str) -> Result<String, ConfigError> {
    let branch = raw.trim();
    if branch.is_empty() || branch.chars().any(char::is_whitespace) {
        return Err(ConfigError::Invalid(
            "branch must be a non-empty name without whitespace".to_string(),
        ));
    }
    Ok(branch.to_string())
}

/// If `[identity]` exists, both fields must be usable as a git identity.
fn validate_identity(section: IdentitySection) -> Result<Identity, ConfigError> {
    let name = section.name.trim();
    let email = section.email.trim();
    if name.is_empty() || email.is_empty() {
        return Err(ConfigError::Invalid(
            "identity.name and identity.email must both be non-empty".to_string(),
        ));
    }
    Ok(Identity {
        name: name.to_string(),
        email: email.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes a config file into a fresh temp dir and returns its path.
    fn config_file(name: &str, body: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.toml");
        std::fs::write(&path, body).unwrap();
        path
    }

    fn home() -> String {
        std::env::var("HOME").expect("tests run with $HOME set")
    }

    #[test]
    fn missing_file_yields_defaults() {
        let missing = std::env::temp_dir().join("brainbag-no-such-config.toml");
        let (config, from_defaults) = load_from(&missing).unwrap();
        assert!(from_defaults);
        assert_eq!(
            config.store_path,
            PathBuf::from(home()).join("basic-memory")
        );
        assert_eq!(config.remote, None);
        assert_eq!(config.interval_seconds, DEFAULT_INTERVAL_SECONDS);
        assert_eq!(config.branch, DEFAULT_BRANCH);
        assert_eq!(
            config.ignore,
            DEFAULT_IGNORE
                .iter()
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
        );
        assert_eq!(config.identity, None);
    }

    #[test]
    fn full_config_parses_with_identity() {
        let path = config_file(
            "brainbag-cfg-full",
            r#"
store_path = "~/notes"
remote = "git@github.com:henrihjm/notes.git"
interval_seconds = 60
branch = "notes"

[sync]
ignore = [".DS_Store", "*.tmp"]

[identity]
name = "Henri"
email = "henri.makivirta@gmail.com"
"#,
        );
        let (config, from_defaults) = load_from(&path).unwrap();
        assert!(!from_defaults);
        assert_eq!(config.store_path, PathBuf::from(home()).join("notes"));
        assert_eq!(
            config.remote.as_deref(),
            Some("git@github.com:henrihjm/notes.git")
        );
        assert_eq!(config.interval_seconds, 60);
        assert_eq!(config.branch, "notes");
        assert_eq!(
            config.ignore,
            vec![".DS_Store".to_string(), "*.tmp".to_string()]
        );
        assert_eq!(
            config.identity,
            Some(Identity {
                name: "Henri".to_string(),
                email: "henri.makivirta@gmail.com".to_string(),
            })
        );
    }

    #[test]
    fn defaults_fill_missing_keys() {
        let path = config_file(
            "brainbag-cfg-partial",
            "store_path = \"/tmp/partial-store\"\n",
        );
        let (config, from_defaults) = load_from(&path).unwrap();
        assert!(!from_defaults, "an existing file is not the defaults path");
        assert_eq!(config.store_path, PathBuf::from("/tmp/partial-store"));
        assert_eq!(config.interval_seconds, DEFAULT_INTERVAL_SECONDS);
        assert_eq!(config.branch, DEFAULT_BRANCH);
    }

    #[test]
    fn invalid_toml_is_a_parse_error() {
        let path = config_file("brainbag-cfg-broken", "store_path = ");
        match load_from(&path) {
            Err(ConfigError::Parse(message)) => {
                assert!(message.contains("not valid sync config"), "{message}");
            }
            other => panic!("expected Parse error, got {other:?}"),
        }
    }

    #[test]
    fn wrong_value_type_is_a_parse_error() {
        let path = config_file("brainbag-cfg-type", "interval_seconds = \"many\"\n");
        assert!(matches!(load_from(&path), Err(ConfigError::Parse(_))));
    }

    #[test]
    fn zero_interval_is_invalid() {
        let path = config_file("brainbag-cfg-zero", "interval_seconds = 0\n");
        match load_from(&path) {
            Err(ConfigError::Invalid(message)) => {
                assert!(message.contains("interval_seconds"), "{message}");
            }
            other => panic!("expected Invalid error, got {other:?}"),
        }
    }

    #[test]
    fn empty_store_path_is_invalid() {
        match validate_store_path("   ") {
            Err(ConfigError::Invalid(message)) => {
                assert!(message.contains("store_path"), "{message}");
            }
            other => panic!("expected Invalid error, got {other:?}"),
        }
    }

    #[test]
    fn tilde_store_path_requires_home() {
        // With $HOME set (test env), ~ expands.
        assert_eq!(
            validate_store_path("~/basic-memory").unwrap(),
            PathBuf::from(home()).join("basic-memory")
        );
    }

    #[test]
    fn remote_rules() {
        // Accepted forms: scp-style, https, ssh URL, local path.
        assert!(validate_remote("git@github.com:henrihjm/notes.git").is_ok());
        assert!(validate_remote("https://github.com/henrihjm/notes.git").is_ok());
        assert!(validate_remote("ssh://git@github.com/henrihjm/notes.git").is_ok());
        assert!(validate_remote("/srv/git/notes.git").is_ok());

        // Rejected: empty, whitespace, non-git scheme.
        assert!(matches!(
            validate_remote("  "),
            Err(ConfigError::Invalid(_))
        ));
        assert!(matches!(
            validate_remote("git@github.com:henri hjm/notes.git"),
            Err(ConfigError::Invalid(_))
        ));
        match validate_remote("ftp://github.com/henrihjm/notes.git") {
            Err(ConfigError::Invalid(message)) => {
                assert!(message.contains("ftp"), "{message}");
            }
            other => panic!("expected Invalid error, got {other:?}"),
        }
    }

    #[test]
    fn branch_must_be_a_bare_name() {
        assert!(matches!(
            validate_branch("   "),
            Err(ConfigError::Invalid(_))
        ));
        assert!(matches!(
            validate_branch("two branches"),
            Err(ConfigError::Invalid(_))
        ));
        assert_eq!(validate_branch("notes").unwrap(), "notes");
    }

    #[test]
    fn identity_requires_both_fields() {
        assert!(validate_identity(IdentitySection {
            name: "  ".to_string(),
            email: "henri.makivirta@gmail.com".to_string(),
        })
        .is_err());
        assert!(validate_identity(IdentitySection {
            name: "Henri".to_string(),
            email: String::new(),
        })
        .is_err());
        assert!(validate_identity(IdentitySection {
            name: "Henri".to_string(),
            email: "henri.makivirta@gmail.com".to_string(),
        })
        .is_ok());
    }

    #[test]
    fn unknown_keys_are_tolerated() {
        let path = config_file(
            "brainbag-cfg-unknown",
            "store_path = \"/tmp/unknown-store\"\nfuture_setting = true\n",
        );
        let (config, _) = load_from(&path).unwrap();
        assert_eq!(config.store_path, PathBuf::from("/tmp/unknown-store"));
    }
}
