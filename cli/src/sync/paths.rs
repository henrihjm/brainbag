//! Path helpers shared by config, discovery, and the lock.
//!
//! Everything here is injectable where it matters: the `*_with` functions
//! take $HOME as a parameter so tests stay pure, and the env-reading
//! wrappers stay one line.

use std::path::{Path, PathBuf};

/// Why a `~` path could not be expanded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ExpandError {
    /// The path uses `~`, but $HOME is unset or empty.
    NoHome,
    /// A `~user` form — only the caller's own home is knowable here.
    Unsupported(String),
}

impl std::fmt::Display for ExpandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoHome => write!(f, "$HOME is unset or empty; cannot resolve ~ paths"),
            Self::Unsupported(path) => {
                write!(f, "cannot expand {path:?}: only ~ and ~/… are supported")
            }
        }
    }
}

/// $HOME as a PathBuf, or the reason it is missing.
pub(crate) fn home_dir() -> Result<PathBuf, ExpandError> {
    match std::env::var("HOME") {
        Ok(home) if !home.trim().is_empty() => Ok(PathBuf::from(home.trim())),
        _ => Err(ExpandError::NoHome),
    }
}

/// Expands a leading `~` to the user's home directory.
///
/// Config values and `PT_VAULT_DIR` may use `~`; both expand through $HOME —
/// the same convention the rest of the crate uses for the default store.
/// The path is otherwise taken literally (no trimming, no normalization).
pub(crate) fn expand_home(path: &str) -> Result<PathBuf, ExpandError> {
    expand_home_with(path, std::env::var("HOME").ok().as_deref())
}

/// `expand_home` with $HOME injected — the pure form tests use.
pub(crate) fn expand_home_with(path: &str, home: Option<&str>) -> Result<PathBuf, ExpandError> {
    if path == "~" {
        let home = home.ok_or(ExpandError::NoHome)?;
        return Ok(PathBuf::from(home));
    }
    if let Some(rest) = path.strip_prefix("~/") {
        let home = home.ok_or(ExpandError::NoHome)?;
        return Ok(PathBuf::from(home).join(rest));
    }
    if path.starts_with('~') {
        return Err(ExpandError::Unsupported(path.to_string()));
    }
    Ok(PathBuf::from(path))
}

/// Checks that `path` exists and is a readable directory.
///
/// `metadata` alone would pass an unreadable directory (permission lives in
/// the directory's own entry), so `read_dir` is the honest readability
/// check — the same one the store-contract stubs use.
pub(crate) fn require_dir(path: &Path) -> Result<(), String> {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_dir() => std::fs::read_dir(path)
            .map(|_| ())
            .map_err(|error| format!("{} is not readable: {error}", path.display())),
        Ok(_) => Err(format!("{} exists but is not a directory", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Err(format!("{} does not exist", path.display()))
        }
        Err(error) => Err(format!("{} cannot be inspected: {error}", path.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bare_tilde_expands_to_home() {
        let expanded = expand_home_with("~", Some("/home/henri")).unwrap();
        assert_eq!(expanded, PathBuf::from("/home/henri"));
    }

    #[test]
    fn tilde_slash_expands_to_home_child() {
        let expanded = expand_home_with("~/basic-memory", Some("/home/henri")).unwrap();
        assert_eq!(expanded, PathBuf::from("/home/henri/basic-memory"));
    }

    #[test]
    fn absolute_path_passes_through() {
        let expanded = expand_home_with("/tmp/store", Some("/home/henri")).unwrap();
        assert_eq!(expanded, PathBuf::from("/tmp/store"));
    }

    #[test]
    fn no_home_is_an_error_for_tilde_paths() {
        assert_eq!(
            expand_home_with("~/basic-memory", None),
            Err(ExpandError::NoHome)
        );
        assert_eq!(expand_home_with("~", None), Err(ExpandError::NoHome));
    }

    #[test]
    fn other_user_tilde_forms_are_unsupported() {
        assert_eq!(
            expand_home_with("~henri/notes", Some("/home/henri")),
            Err(ExpandError::Unsupported("~henri/notes".to_string()))
        );
    }

    #[test]
    fn require_dir_rejects_missing_and_files() {
        let missing = Path::new("/nonexistent/brainbag-store");
        assert_eq!(
            require_dir(missing),
            Err(format!("{} does not exist", missing.display()))
        );

        let file = std::env::temp_dir().join(format!("brainbag-paths-file-{}", std::process::id()));
        std::fs::write(&file, "not a store").unwrap();
        assert_eq!(
            require_dir(&file),
            Err(format!("{} exists but is not a directory", file.display()))
        );
        std::fs::remove_file(&file).unwrap();

        let dir = std::env::temp_dir().join(format!("brainbag-paths-dir-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(require_dir(&dir), Ok(()));
        std::fs::remove_dir(&dir).unwrap();
    }
}
