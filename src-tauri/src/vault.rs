// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! Vault I/O: note CRUD over the on-disk Markdown store.
//!
//! Path handling is secure by default: note paths are vault-relative, never
//! absolute, never contain `..`, never resolve through symlinks, and always
//! target a `.md` file inside the vault root. The vault root comes from
//! `PT_VAULT_PATH` or defaults to `~/basic-memory` (basic-memory's default
//! project location).

use std::fmt;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_yaml::Value;

use crate::frontmatter::{split, NoteDoc, NoteWrite, RawNote};

/// Env var overriding the default vault root (used by the browser-mode dev
/// server and tests; the packaged app passes the picked folder directly).
pub const VAULT_PATH_ENV: &str = "PT_VAULT_PATH";

const DEFAULT_VAULT_DIR: &str = "basic-memory";
const NOTE_EXTENSION: &str = "md";

/// A note as the UI sees it — the IPC contract from the spec.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Note {
    /// Vault-relative path, e.g. `meetings/2026-09-24 standup.md`.
    pub path: String,
    /// Frontmatter `title` → first H1 → file stem.
    pub title: String,
    pub tags: Vec<String>,
    /// Markdown below the frontmatter.
    pub body: String,
    /// File mtime, epoch seconds.
    pub updated_at: i64,
}

#[derive(Debug)]
pub enum VaultError {
    /// The vault root does not exist — the UI shows its no-vault state.
    VaultMissing(String),
    NotFound(String),
    /// The path escapes the vault root or is otherwise not a plain note path.
    InvalidPath(String),
    NotMarkdown(String),
    Io(std::io::Error),
    Frontmatter(crate::frontmatter::FrontmatterError),
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::VaultMissing(root) => write!(f, "vault folder is missing: {root}"),
            Self::NotFound(path) => write!(f, "note not found: {path}"),
            Self::InvalidPath(path) => {
                write!(
                    f,
                    "path must stay inside the vault as a relative note path: {path}"
                )
            }
            Self::NotMarkdown(path) => write!(f, "not a Markdown note: {path}"),
            Self::Io(e) => write!(f, "vault I/O error: {e}"),
            Self::Frontmatter(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for VaultError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(e) => Some(e),
            Self::Frontmatter(e) => Some(e),
            _ => None,
        }
    }
}

impl From<std::io::Error> for VaultError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

impl From<crate::frontmatter::FrontmatterError> for VaultError {
    fn from(e: crate::frontmatter::FrontmatterError) -> Self {
        Self::Frontmatter(e)
    }
}

// Tauri serializes command errors to the UI as this display string.
impl Serialize for VaultError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// The vault: a root folder plus the CRUD operations over its `.md` files.
pub struct Vault {
    root: PathBuf,
}

impl Vault {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    /// Default root: `$PT_VAULT_PATH` if set, else `~/basic-memory`.
    pub fn default_root() -> PathBuf {
        if let Ok(path) = std::env::var(VAULT_PATH_ENV) {
            if !path.is_empty() {
                return PathBuf::from(path);
            }
        }
        match std::env::var("HOME") {
            Ok(home) if !home.is_empty() => Path::new(&home).join(DEFAULT_VAULT_DIR),
            // No HOME in the environment: fall back to a relative folder so
            // the path is at least well-formed; the UI's no-vault state will
            // surface the missing folder.
            _ => PathBuf::from(DEFAULT_VAULT_DIR),
        }
    }

    /// All notes under the root, sorted by path for a deterministic list.
    pub fn list_notes(&self) -> Result<Vec<Note>, VaultError> {
        if !self.root.exists() {
            return Err(VaultError::VaultMissing(self.root.display().to_string()));
        }
        let mut files = Vec::new();
        collect_markdown(&self.root, &mut files)?;
        files.sort();
        files
            .iter()
            .map(|path| {
                let rel = self.relative(path);
                self.note_at(&rel, path)
            })
            .collect()
    }

    pub fn read_note(&self, rel: &str) -> Result<Note, VaultError> {
        let path = self.resolve(rel)?;
        self.note_at(rel, &path)
    }

    /// Write `doc` to `rel`, creating or updating the file.
    ///
    /// For existing files the on-disk YAML wins and only the tags and body
    /// are applied; `doc.frontmatter.rest` is honored only when creating a
    /// file that has no frontmatter yet. Returns the note as it now reads.
    pub fn write_note(&self, rel: &str, doc: &NoteWrite) -> Result<Note, VaultError> {
        let path = self.resolve(rel)?;
        let raw = if path.exists() {
            split(&fs::read_to_string(&path)?)
        } else {
            RawNote::default()
        };
        let rendered = crate::frontmatter::render(&raw, doc)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&path, rendered)?;
        self.note_at(rel, &path)
    }

    /// Permanently remove a note. There is no trash in the MVP — the UI's
    /// confirm dialog and the activity feed are the safety nets (spec).
    pub fn delete_note(&self, rel: &str) -> Result<(), VaultError> {
        let path = self.resolve(rel)?;
        fs::remove_file(&path).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => VaultError::NotFound(rel.to_string()),
            _ => VaultError::Io(e),
        })
    }

    /// Validate a vault-relative note path and resolve it under the root,
    /// refusing anything that could read or write outside the vault.
    fn resolve(&self, rel: &str) -> Result<PathBuf, VaultError> {
        let invalid = || VaultError::InvalidPath(rel.to_string());
        let rel_path = Path::new(rel);
        if rel.is_empty() || rel_path.is_absolute() {
            return Err(invalid());
        }
        for component in rel_path.components() {
            // `..`, `.`, and Windows-style prefixes never appear in a
            // legitimate vault-relative note path.
            if !matches!(component, Component::Normal(_)) {
                return Err(invalid());
            }
        }
        if !rel_path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case(NOTE_EXTENSION))
        {
            return Err(VaultError::NotMarkdown(rel.to_string()));
        }

        let root_canonical = self.root.canonicalize().map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                VaultError::VaultMissing(self.root.display().to_string())
            }
            _ => VaultError::Io(e),
        })?;

        let full = self.root.join(rel_path);
        // The app owns plain files, not links: a symlink inside the vault
        // must never be followed out of it.
        if full.is_symlink() {
            return Err(invalid());
        }
        // Canonicalize the nearest existing ancestor; components below it do
        // not exist yet and therefore cannot be symlinks.
        let mut probe = full.clone();
        let mut tail: Vec<std::ffi::OsString> = Vec::new();
        let canonical = loop {
            match probe.canonicalize() {
                Ok(canon) => break canon,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    tail.push(probe.file_name().ok_or_else(invalid)?.to_os_string());
                    probe = probe
                        .parent()
                        .map(|parent| parent.to_path_buf())
                        .ok_or_else(invalid)?;
                }
                Err(e) => return Err(VaultError::Io(e)),
            }
        };
        if !canonical.starts_with(&root_canonical) {
            return Err(invalid());
        }
        let mut resolved = canonical;
        for part in tail.iter().rev() {
            resolved.push(part);
        }
        Ok(resolved)
    }

    /// Read one note file into the [`Note`] view. `rel` is returned as
    /// `Note::path` (vault-relative); `path` is where the bytes come from.
    fn note_at(&self, rel: &str, path: &Path) -> Result<Note, VaultError> {
        let text = fs::read_to_string(path)?;
        let raw = split(&text);
        let doc = crate::frontmatter::parse(raw.frontmatter.as_deref().unwrap_or(""))?;
        let stem = path
            .file_stem()
            .map_or_else(|| rel.to_string(), |s| s.to_string_lossy().to_string());
        let updated_at = fs::metadata(path)?
            .modified()?
            .duration_since(UNIX_EPOCH)
            // Pre-1970 mtimes are unrepresentable; zero is the honest floor.
            .map_or(0, |d| d.as_secs() as i64);
        Ok(Note {
            path: rel.to_string(),
            title: derive_title(&doc, &raw.body, &stem),
            tags: doc.tags,
            body: raw.body,
            updated_at,
        })
    }

    /// Vault-relative path of a file collected under the root.
    fn relative(&self, path: &Path) -> String {
        path.strip_prefix(&self.root).map_or_else(
            |_| path.display().to_string(),
            |rel| rel.to_string_lossy().to_string(),
        )
    }
}

/// Recursively collect `.md` files; hidden entries (`.git`, `.basic-memory`,
/// `.obsidian`) are not notes.
fn collect_markdown(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), VaultError> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect_markdown(&path, out)?;
        } else if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case(NOTE_EXTENSION))
        {
            out.push(path);
        }
    }
    Ok(())
}

/// Frontmatter `title` → first H1 → file stem, per the spec's Note contract.
fn derive_title(doc: &NoteDoc, body: &str, stem: &str) -> String {
    if let Some(Value::String(title)) = doc.rest.get("title") {
        let title = title.trim();
        if !title.is_empty() {
            return title.to_string();
        }
    }
    for line in body.lines() {
        if let Some(heading) = line.strip_prefix("# ") {
            let heading = heading.trim();
            if !heading.is_empty() {
                return heading.to_string();
            }
        }
    }
    stem.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::NoteDoc;
    use tempfile::TempDir;

    fn test_vault() -> (Vault, TempDir) {
        let dir = TempDir::new().expect("tempdir");
        (Vault::new(dir.path().to_path_buf()), dir)
    }

    fn write_file(path: &Path, contents: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("mkdir");
        }
        fs::write(path, contents).expect("write");
    }

    fn doc(tags: &[&str], body: &str) -> NoteWrite {
        NoteWrite {
            frontmatter: NoteDoc {
                tags: tags.iter().map(|t| t.to_string()).collect(),
                ..NoteDoc::default()
            },
            body: body.to_string(),
        }
    }

    #[test]
    fn list_notes_finds_md_files_recursively_and_skips_hidden() {
        let (vault, dir) = test_vault();
        write_file(&dir.path().join("root.md"), "root\n");
        write_file(&dir.path().join("meetings/standup.md"), "standup\n");
        write_file(&dir.path().join("meetings/one-on-one/notes.md"), "notes\n");
        write_file(&dir.path().join("not-a-note.txt"), "skip\n");
        write_file(&dir.path().join(".obsidian/config.md"), "skip\n");

        let notes = vault.list_notes().expect("list");
        let paths: Vec<&str> = notes.iter().map(|n| n.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "meetings/one-on-one/notes.md",
                "meetings/standup.md",
                "root.md"
            ]
        );
    }

    #[test]
    fn list_notes_on_missing_vault_is_an_error_not_an_empty_list() {
        let (vault, dir) = test_vault();
        let empty = Vault::new(dir.path().join("nope"));
        assert!(matches!(
            empty.list_notes(),
            Err(VaultError::VaultMissing(_))
        ));
        let _ = vault;
    }

    #[test]
    fn title_follows_frontmatter_then_h1_then_stem() {
        let (vault, dir) = test_vault();
        write_file(
            &dir.path().join("a.md"),
            "---\ntitle: From Frontmatter\n---\nbody\n",
        );
        write_file(&dir.path().join("b.md"), "# From Heading\n\nbody\n");
        write_file(&dir.path().join("c.md"), "no title anywhere\n");
        // `##` is not an H1, so the title falls back to the file stem.
        write_file(&dir.path().join("d.md"), "## Not an h1\n");

        let notes = vault.list_notes().expect("list");
        let titles: Vec<&str> = notes.iter().map(|n| n.title.as_str()).collect();
        assert_eq!(titles, ["From Frontmatter", "From Heading", "c", "d"]);
    }

    #[test]
    fn write_creates_body_only_file_when_nothing_app_owned_exists() {
        let (vault, dir) = test_vault();
        let note = vault
            .write_note("new/note.md", &doc(&[], "hello\n"))
            .expect("write");
        assert_eq!(note.path, "new/note.md");
        assert_eq!(note.title, "note");
        assert!(note.tags.is_empty());
        let on_disk = fs::read_to_string(dir.path().join("new/note.md")).expect("read");
        assert_eq!(on_disk, "hello\n");
    }

    #[test]
    fn write_create_adds_canonical_tags_frontmatter() {
        let (vault, dir) = test_vault();
        vault
            .write_note("note.md", &doc(&["a", "b"], "hello\n"))
            .expect("write");
        let on_disk = fs::read_to_string(dir.path().join("note.md")).expect("read");
        assert_eq!(on_disk, "---\ntags:\n- a\n- b\n---\nhello\n");
    }

    #[test]
    fn write_on_existing_file_keeps_unknown_keys_byte_for_byte() {
        let (vault, dir) = test_vault();
        let original = "---\n# hand-written\npermalink: keep-me\ncreated: '2026-09-24T10:30:00.000000Z'\ntags:\n- old\n---\nold body\n";
        write_file(&dir.path().join("note.md"), original);

        let note = vault
            .write_note("note.md", &doc(&["new"], "new body\n"))
            .expect("write");
        assert_eq!(note.tags, ["new"]);
        let on_disk = fs::read_to_string(dir.path().join("note.md")).expect("read");
        assert_eq!(
            on_disk,
            "---\n# hand-written\npermalink: keep-me\ncreated: '2026-09-24T10:30:00.000000Z'\ntags:\n- new\n---\nnew body\n"
        );
    }

    #[test]
    fn write_with_unchanged_content_is_a_no_op_byte_for_byte() {
        let (vault, dir) = test_vault();
        let original = "---\npermalink: keep-me\ntags: [odd, formatting]\n---\nbody\n";
        write_file(&dir.path().join("note.md"), original);

        let raw_note = crate::frontmatter::split(original);
        let existing =
            crate::frontmatter::parse(raw_note.frontmatter.as_deref().unwrap()).expect("parses");
        vault
            .write_note(
                "note.md",
                &NoteWrite {
                    frontmatter: existing,
                    body: "body\n".into(),
                },
            )
            .expect("write");
        let on_disk = fs::read_to_string(dir.path().join("note.md")).expect("read");
        assert_eq!(on_disk, original);
    }

    #[test]
    fn write_ignores_stale_rest_and_keeps_disk_values() {
        let (vault, dir) = test_vault();
        write_file(
            &dir.path().join("note.md"),
            "---\npermalink: disk-value\n---\nbody\n",
        );

        // A stale UI view claims a different permalink; the disk must win.
        let mut rest = indexmap::IndexMap::new();
        rest.insert(
            "permalink".to_string(),
            Value::String("stale-value".to_string()),
        );
        vault
            .write_note(
                "note.md",
                &NoteWrite {
                    frontmatter: NoteDoc {
                        tags: Vec::new(),
                        rest,
                    },
                    body: "body\n".into(),
                },
            )
            .expect("write");
        let on_disk = fs::read_to_string(dir.path().join("note.md")).expect("read");
        assert!(on_disk.contains("permalink: disk-value"));
        assert!(!on_disk.contains("stale-value"));
    }

    #[test]
    fn delete_removes_the_file_and_errors_when_missing() {
        let (vault, dir) = test_vault();
        write_file(&dir.path().join("gone.md"), "bye\n");
        vault.delete_note("gone.md").expect("delete");
        assert!(!dir.path().join("gone.md").exists());
        assert!(matches!(
            vault.delete_note("gone.md"),
            Err(VaultError::NotFound(_))
        ));
    }

    #[test]
    fn path_validation_rejects_escapes_and_non_markdown() {
        let (vault, _dir) = test_vault();
        for bad in [
            "../outside.md",
            "sub/../../outside.md",
            "/etc/passwd.md",
            "note.txt",
            "",
            "./note.md",
        ] {
            let result = vault.read_note(bad);
            assert!(
                matches!(
                    result,
                    Err(VaultError::InvalidPath(_)) | Err(VaultError::NotMarkdown(_))
                ),
                "{bad:?} must be rejected, got {result:?}"
            );
        }
        // `~` is never shell-expanded: it resolves as a literal (missing)
        // folder name inside the vault, so NotFound is the honest outcome.
        let tilde = vault.read_note("~/basic-memory/notes.md");
        assert!(
            matches!(&tilde, Err(VaultError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound),
            "tilde paths must not be expanded, got {tilde:?}"
        );
    }

    #[test]
    fn symlinked_notes_cannot_escape_the_vault() {
        let (vault, dir) = test_vault();
        let outside = dir.path().join("outside.md");
        write_file(&outside, "secret\n");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, dir.path().join("link.md")).expect("symlink");

        assert!(matches!(
            vault.read_note("link.md"),
            Err(VaultError::InvalidPath(_))
        ));
        assert!(matches!(
            vault.write_note("link.md", &doc(&[], "x\n")),
            Err(VaultError::InvalidPath(_))
        ));
        assert!(matches!(
            vault.delete_note("link.md"),
            Err(VaultError::InvalidPath(_))
        ));
    }

    #[test]
    fn note_paths_keep_spaces_and_unicode() {
        let (vault, dir) = test_vault();
        write_file(
            &dir.path().join("meetings/2026-09-24 standup.md"),
            "---\ntags:\n- work\n---\nbody\n",
        );
        let note = vault
            .read_note("meetings/2026-09-24 standup.md")
            .expect("read");
        assert_eq!(note.path, "meetings/2026-09-24 standup.md");
        assert_eq!(note.tags, ["work"]);
        assert_eq!(note.body, "body\n");
    }
}
