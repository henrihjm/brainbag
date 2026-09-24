//! The cycle lock: at most one sync cycle at a time, machine-wide.
//!
//! flock (via std's file locking) on `~/.config/brainbag/sync.lock`
//! serializes scheduled and manual `sync run` invocations (spec, cycle
//! step 1): a held lock means another cycle is live — the loser skips
//! cleanly and exits 0 rather than piling up behind it. Closing the handle
//! releases the lock, so dropping the guard ends the cycle's claim.

use std::fmt;
use std::fs::{File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};

use super::paths::home_dir;

/// An acquired cycle lock. Dropping it closes the file handle, which
/// releases the flock and lets the next cycle proceed.
#[derive(Debug)]
pub(crate) struct CycleLock {
    /// Held only for its `Drop`: closing the handle releases the flock,
    /// so this field is never read — dead-code's complaint is expected.
    #[allow(dead_code)]
    file: File,
    path: PathBuf,
}

/// Cycle-lock failures.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LockError {
    /// The lock file's parent directory could not be created, or the file
    /// could not be opened or locked.
    Io(String),
}

impl fmt::Display for LockError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for LockError {}

/// The cycle lock's home: `~/.config/brainbag/sync.lock`.
pub(crate) fn default_lock_path() -> Result<PathBuf, LockError> {
    match home_dir() {
        Ok(home) => Ok(home.join(".config/brainbag/sync.lock")),
        Err(error) => Err(LockError::Io(error.to_string())),
    }
}

impl CycleLock {
    /// Tries to acquire the cycle lock at `path`, creating the file (and
    /// its brainbag-owned parent directories) if needed. `Ok(None)` means
    /// another cycle holds the lock — the caller skips this cycle and
    /// exits 0 (spec, cycle step 1).
    pub(crate) fn acquire(path: &Path) -> Result<Option<Self>, LockError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| {
                LockError::Io(format!("cannot create {}: {error}", parent.display()))
            })?;
        }
        let file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .read(true)
            .open(path)
            .map_err(|error| LockError::Io(format!("cannot open {}: {error}", path.display())))?;
        match file.try_lock() {
            Ok(()) => Ok(Some(Self {
                file,
                path: path.to_path_buf(),
            })),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(error)) => Err(LockError::Io(format!(
                "cannot lock {}: {error}",
                path.display()
            ))),
        }
    }

    /// The locked file's path, for messages and diagnostics.
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_acquire_while_held_is_none() {
        let path = std::env::temp_dir().join(format!("brainbag-lock-held-{}", std::process::id()));
        let first = CycleLock::acquire(&path)
            .unwrap()
            .expect("first acquire wins");
        let second = CycleLock::acquire(&path).unwrap();
        assert!(
            second.is_none(),
            "a held lock must reject a second acquirer"
        );
        drop(first);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn drop_releases_the_lock() {
        let path =
            std::env::temp_dir().join(format!("brainbag-lock-release-{}", std::process::id()));
        {
            let _guard = CycleLock::acquire(&path).unwrap().expect("first acquire");
        }
        let again = CycleLock::acquire(&path).unwrap();
        assert!(again.is_some(), "dropping the guard must release the flock");
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn parent_directories_are_created() {
        let deep = std::env::temp_dir()
            .join(format!("brainbag-lock-nested-{}", std::process::id()))
            .join("deep/nested/config");
        let guard = CycleLock::acquire(&deep).unwrap();
        assert!(guard.is_some(), "the lock file's parents are created");
        assert!(std::fs::metadata(&deep).is_ok());
        drop(guard);
        std::fs::remove_dir_all(deep.parent().unwrap().parent().unwrap()).unwrap();
    }
}
