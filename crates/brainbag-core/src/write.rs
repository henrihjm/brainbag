//! Safe writes for the note store: content hashing, atomic temp-file +
//! rename writes, and conflict-checked saves. The dashboard is one writer
//! among several (MCP clients, editors, git sync) — every save re-checks
//! file state against external writers.

use std::fs;
use std::io::Write;
use std::path::Path;

use crate::note::Note;

/// SHA-256 of raw file bytes — the conflict baseline carried on every note.
pub fn hash_bytes(bytes: &[u8]) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher.finalize().into()
}

#[derive(Debug)]
pub enum WriteError {
    Io(std::io::Error),
}

impl std::fmt::Display for WriteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            WriteError::Io(e) => write!(f, "atomic write failed: {e}"),
        }
    }
}

impl std::error::Error for WriteError {}

impl From<std::io::Error> for WriteError {
    fn from(e: std::io::Error) -> Self {
        WriteError::Io(e)
    }
}

/// Write bytes atomically: create a temp file in the target's directory
/// (same filesystem, so the rename is atomic), fsync it, rename over the
/// target. A crash never truncates a note; a failed write removes the temp
/// file so none is ever left behind.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), WriteError> {
    let dir = path.parent().ok_or_else(|| {
        WriteError::Io(std::io::Error::other(
            "write target has no parent directory",
        ))
    })?;
    fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| WriteError::Io(std::io::Error::other("write target has no file name")))?;
    let tmp = dir.join(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));

    let attempt = || -> Result<(), WriteError> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)?;
        // Best-effort directory fsync so the rename itself is durable.
        if let Ok(d) = fs::File::open(dir) {
            let _ = d.sync_all();
        }
        Ok(())
    };

    match attempt() {
        Ok(()) => Ok(()),
        Err(err) => {
            // No temp file left behind, whatever went wrong.
            let _ = fs::remove_file(&tmp);
            Err(err)
        }
    }
}

#[derive(Debug)]
pub enum SaveError {
    /// The file changed underneath since the caller loaded it.
    Conflict {
        current: [u8; 32],
    },
    /// The note cannot be serialized (its frontmatter never parsed).
    Unserializable(crate::note::FrontmatterError),
    Io(std::io::Error),
}

impl std::fmt::Display for SaveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SaveError::Conflict { .. } => write!(f, "conflict: file changed since load"),
            SaveError::Unserializable(e) => write!(f, "note cannot be serialized: {e}"),
            SaveError::Io(e) => write!(f, "save failed: {e}"),
        }
    }
}

impl std::error::Error for SaveError {}

/// Save `note` over its file only if the on-disk content still hashes to
/// `base_hash` — the value the caller loaded with. Returns the hash of the
/// freshly written bytes (the caller's next `base_hash`).
pub fn save_note(
    store_root: &Path,
    note: &Note,
    base_hash: [u8; 32],
) -> Result<[u8; 32], SaveError> {
    let target = store_root.join(&note.path);
    let on_disk = fs::read(&target).map_err(SaveError::Io)?;
    let current = hash_bytes(&on_disk);
    if current != base_hash {
        return Err(SaveError::Conflict { current });
    }
    let raw = note.to_markdown().map_err(SaveError::Unserializable)?;
    let new_hash = hash_bytes(raw.as_bytes());
    atomic_write(&target, raw.as_bytes()).map_err(|e| match e {
        WriteError::Io(io) => SaveError::Io(io),
    })?;
    Ok(new_hash)
}

/// Create a brand-new note file; errors if the path already exists (the
/// capture flow re-checks instead of clobbering).
pub fn create_note(store_root: &Path, note: &Note) -> Result<[u8; 32], SaveError> {
    let target = store_root.join(&note.path);
    if target.exists() {
        let current = hash_bytes(&fs::read(&target).map_err(SaveError::Io)?);
        return Err(SaveError::Conflict { current });
    }
    let raw = note.to_markdown().map_err(SaveError::Unserializable)?;
    let new_hash = hash_bytes(raw.as_bytes());
    atomic_write(&target, raw.as_bytes()).map_err(|e| match e {
        WriteError::Io(io) => SaveError::Io(io),
    })?;
    Ok(new_hash)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::parse_note;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn sample_raw() -> String {
        "---\ntitle: Coffee\npermalink: coffee\ntags:\n- drink\n---\n\nPour over.\n".to_string()
    }

    #[test]
    fn atomic_write_replaces_content_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("note.md");
        fs::write(&target, b"old").unwrap();
        atomic_write(&target, b"new").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        // No temp files left behind on success.
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn atomic_write_creates_missing_directories() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("nested/deep/note.md");
        atomic_write(&target, b"content").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"content");
    }

    #[test]
    fn failed_atomic_write_leaves_no_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        // A directory where the target file should be: the final rename
        // fails (EISDIR) after the temp file was written, exercising the
        // cleanup path.
        let target = dir.path().join("blocked.md");
        fs::create_dir(&target).unwrap();
        assert!(atomic_write(&target, b"content").is_err());
        let leftovers: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "temp file left behind: {leftovers:?}");
        // The blocking directory is untouched.
        assert!(target.is_dir());
    }

    #[test]
    fn save_note_succeeds_with_matching_base_hash() {
        let dir = tempfile::tempdir().unwrap();
        let raw = sample_raw();
        fs::write(dir.path().join("coffee.md"), &raw).unwrap();
        let note = parse_note(
            "coffee.md".into(),
            &raw,
            UNIX_EPOCH + std::time::Duration::from_secs(10),
        );
        let base = hash_bytes(raw.as_bytes());
        let mut edited = note.clone();
        edited.body = "Pour over, slowly.\n".to_string();

        let new_hash = save_note(dir.path(), &edited, base).unwrap();
        let on_disk = fs::read(dir.path().join("coffee.md")).unwrap();
        assert_eq!(new_hash, hash_bytes(&on_disk));
        // Round-trip: the saved bytes re-parse to the edited note.
        let reloaded = parse_note(
            "coffee.md".into(),
            &String::from_utf8(on_disk).unwrap(),
            edited.mtime,
        );
        assert_eq!(reloaded.body, edited.body);
        assert_eq!(reloaded.title, "Coffee");
        assert_eq!(reloaded.permalink.as_deref(), Some("coffee"));
    }

    #[test]
    fn save_over_externally_modified_file_conflicts() {
        let dir = tempfile::tempdir().unwrap();
        let raw = sample_raw();
        let path = dir.path().join("coffee.md");
        fs::write(&path, &raw).unwrap();
        let note = parse_note("coffee.md".into(), &raw, UNIX_EPOCH);
        let base = hash_bytes(raw.as_bytes());

        // Another writer (MCP client, editor) rewrites the file.
        fs::write(
            &path,
            "---\ntitle: Coffee\npermalink: coffee\n---\n\nRewritten elsewhere.\n",
        )
        .unwrap();

        let mut edited = note.clone();
        edited.body = "My draft.\n".to_string();
        match save_note(dir.path(), &edited, base) {
            Err(SaveError::Conflict { current }) => {
                assert_eq!(current, hash_bytes(&fs::read(&path).unwrap()));
            }
            other => panic!("expected conflict, got {other:?}"),
        }
        // The external edit is intact; nothing was overwritten.
        assert!(String::from_utf8_lossy(&fs::read(&path).unwrap()).contains("Rewritten elsewhere."));
    }

    #[test]
    fn create_note_makes_new_file_and_conflicts_when_it_exists() {
        let dir = tempfile::tempdir().unwrap();
        let note = parse_note("fresh.md".into(), &sample_raw(), SystemTime::now());
        let hash = create_note(dir.path(), &note).unwrap();
        let on_disk = fs::read(dir.path().join("fresh.md")).unwrap();
        assert_eq!(hash, hash_bytes(&on_disk));

        // Second create with the same path conflicts.
        assert!(matches!(
            create_note(dir.path(), &note),
            Err(SaveError::Conflict { .. })
        ));
    }
}
