//! Store discovery: which directory is the Markdown store.
//!
//! Precedence (spec): the `PT_VAULT_DIR` env override, then the config's
//! `store_path`, then the canonical `~/basic-memory`. Discovery never
//! creates the store — Basic Memory or the user brings it into existence —
//! so an explicit-but-missing path is an error, never a silent fallback to
//! a lower-precedence candidate.

use std::fmt;
use std::path::{Path, PathBuf};

use super::config::DEFAULT_STORE_PATH;
use super::paths::{expand_home, require_dir, ExpandError};

/// Where a discovered store path came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StoreSource {
    /// The `PT_VAULT_DIR` environment override.
    EnvOverride,
    /// The config file's `store_path`.
    Config,
    /// The canonical default, `~/basic-memory`.
    DefaultLocation,
}

impl fmt::Display for StoreSource {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::EnvOverride => "PT_VAULT_DIR",
            Self::Config => "config store_path",
            Self::DefaultLocation => "the default location (~/basic-memory)",
        })
    }
}

/// A discovered store: the path and where it came from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Store {
    pub path: PathBuf,
    pub source: StoreSource,
}

/// Discovery failures, each with a message a user can act on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum DiscoveryError {
    /// `PT_VAULT_DIR` is set but empty after trimming.
    EmptyOverride,
    /// $HOME is unset, so a `~` path cannot expand.
    NoHome,
    /// The candidate path is unusable: missing, not a directory, not
    /// readable, or a `~` form brainbag cannot expand. brainbag never
    /// creates the store.
    Unusable {
        path: PathBuf,
        source: StoreSource,
        detail: String,
    },
}

impl fmt::Display for DiscoveryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyOverride => f.write_str(
                "PT_VAULT_DIR is set but empty — set it to an existing store directory or unset it",
            ),
            Self::NoHome => f.write_str("$HOME is unset or empty; cannot resolve ~ paths"),
            Self::Unusable { path, source, detail } => write!(
                f,
                "no usable store at {} (from {source}): {detail}. brainbag never creates the store — \
                 create it with basic-memory, or point PT_VAULT_DIR at an existing directory",
                path.display()
            ),
        }
    }
}

/// Discovers the store: `PT_VAULT_DIR`, then the config's (already
/// expanded) `store_path`, then the default. `config_store_path` is None
/// when no config file exists, so a missing default reports itself as the
/// default rather than as "the config's" choice.
pub(crate) fn discover(
    vault_dir_override: Option<&str>,
    config_store_path: Option<&Path>,
) -> Result<Store, DiscoveryError> {
    let default = match expand_home(DEFAULT_STORE_PATH) {
        Ok(default) => default,
        Err(ExpandError::NoHome) => return Err(DiscoveryError::NoHome),
        // DEFAULT_STORE_PATH is a plain `~/…` path; nothing else can fail.
        Err(ExpandError::Unsupported(_)) => unreachable!(),
    };
    discover_with(vault_dir_override, config_store_path, &default)
}

/// `discover` with the default location injected — the pure form tests use.
pub(crate) fn discover_with(
    vault_dir_override: Option<&str>,
    config_store_path: Option<&Path>,
    default_store: &Path,
) -> Result<Store, DiscoveryError> {
    if let Some(raw) = vault_dir_override {
        return candidate(raw, StoreSource::EnvOverride);
    }
    if let Some(path) = config_store_path {
        return candidate_path(path, StoreSource::Config);
    }
    candidate_path(default_store, StoreSource::DefaultLocation)
}

/// Resolves a raw path string (the env override may use `~`) into a store.
fn candidate(raw: &str, source: StoreSource) -> Result<Store, DiscoveryError> {
    if raw.trim().is_empty() {
        return Err(DiscoveryError::EmptyOverride);
    }
    let path = match expand_home(raw) {
        Ok(path) => path,
        Err(ExpandError::NoHome) => return Err(DiscoveryError::NoHome),
        Err(error @ ExpandError::Unsupported(_)) => {
            return Err(DiscoveryError::Unusable {
                path: PathBuf::from(raw),
                source,
                detail: error.to_string(),
            });
        }
    };
    candidate_path(&path, source)
}

/// An existing, readable directory becomes the store; anything else is an
/// error naming the source — never a fallback, never a mkdir.
fn candidate_path(path: &Path, source: StoreSource) -> Result<Store, DiscoveryError> {
    match require_dir(path) {
        Ok(()) => Ok(Store {
            path: path.to_path_buf(),
            source,
        }),
        Err(detail) => Err(DiscoveryError::Unusable {
            path: path.to_path_buf(),
            source,
            detail,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh, empty directory — a readable store root.
    fn store_dir(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn override_wins_over_config_and_default() {
        let store = store_dir("brainbag-disc-override");
        let config = store_dir("brainbag-disc-override-config");
        let default = store_dir("brainbag-disc-override-default");
        let found =
            discover_with(Some(&store.display().to_string()), Some(&config), &default).unwrap();
        assert_eq!(
            found,
            Store {
                path: store.clone(),
                source: StoreSource::EnvOverride,
            }
        );
    }

    #[test]
    fn config_wins_over_default() {
        let config = store_dir("brainbag-disc-config");
        let default = store_dir("brainbag-disc-default");
        let found = discover_with(None, Some(&config), &default).unwrap();
        assert_eq!(
            found,
            Store {
                path: config,
                source: StoreSource::Config,
            }
        );
    }

    #[test]
    fn default_used_when_nothing_else_is_set() {
        let default = store_dir("brainbag-disc-default-only");
        let found = discover_with(None, None, &default).unwrap();
        assert_eq!(
            found,
            Store {
                path: default,
                source: StoreSource::DefaultLocation,
            }
        );
    }

    #[test]
    fn missing_override_is_an_error_not_a_fallback() {
        let config = store_dir("brainbag-disc-missing-config");
        let default = store_dir("brainbag-disc-missing-default");
        let missing = std::env::temp_dir().join("brainbag-disc-no-such-store");
        match discover_with(
            Some(&missing.display().to_string()),
            Some(&config),
            &default,
        ) {
            Err(DiscoveryError::Unusable { path, source, .. }) => {
                assert_eq!(path, missing);
                assert_eq!(source, StoreSource::EnvOverride);
            }
            other => panic!("expected Unusable, got {other:?}"),
        }
    }

    #[test]
    fn missing_config_store_is_an_error_not_a_fallback() {
        let default = store_dir("brainbag-disc-cfg-missing-default");
        let missing = std::env::temp_dir().join("brainbag-disc-no-such-config-store");
        match discover_with(None, Some(&missing), &default) {
            Err(DiscoveryError::Unusable { source, .. }) => {
                assert_eq!(source, StoreSource::Config);
            }
            other => panic!("expected Unusable, got {other:?}"),
        }
    }

    #[test]
    fn missing_default_reports_the_default_source() {
        let missing = std::env::temp_dir().join("brainbag-disc-no-such-default");
        match discover_with(None, None, &missing) {
            Err(DiscoveryError::Unusable { source, .. }) => {
                assert_eq!(source, StoreSource::DefaultLocation);
            }
            other => panic!("expected Unusable, got {other:?}"),
        }
    }

    #[test]
    fn empty_override_is_its_own_error() {
        let default = store_dir("brainbag-disc-empty-override");
        assert_eq!(
            discover_with(Some("   "), None, &default),
            Err(DiscoveryError::EmptyOverride)
        );
    }

    #[test]
    fn store_may_not_be_a_file() {
        let file = std::env::temp_dir().join(format!("brainbag-disc-file-{}", std::process::id()));
        std::fs::write(&file, "not a store").unwrap();
        match discover_with(Some(&file.display().to_string()), None, &file) {
            Err(DiscoveryError::Unusable { detail, .. }) => {
                assert!(detail.contains("not a directory"), "{detail}");
            }
            other => panic!("expected Unusable, got {other:?}"),
        }
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn discovery_error_display_names_the_remediation() {
        let error = DiscoveryError::Unusable {
            path: PathBuf::from("/tmp/store"),
            source: StoreSource::EnvOverride,
            detail: "does not exist".to_string(),
        };
        let message = error.to_string();
        assert!(message.contains("never creates the store"), "{message}");
        assert!(message.contains("PT_VAULT_DIR"), "{message}");
    }
}
