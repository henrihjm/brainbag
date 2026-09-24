//! Note file I/O — the filesystem seam over the frontmatter engine.
//!
//! Reading is a plain split of the on-disk bytes; writing always goes
//! through [`crate::frontmatter::render`], so a file that cannot be parsed
//! back is an error at the seam, never a corrupted file on disk.

use std::fmt;
use std::fs;
use std::path::Path;

use crate::frontmatter::{render, split, FrontmatterError, NoteWrite, RawNote};

#[derive(Debug)]
pub enum NoteIoError {
    Io(std::io::Error),
    Frontmatter(FrontmatterError),
}

impl fmt::Display for NoteIoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(e) => write!(f, "note I/O error: {e}"),
            Self::Frontmatter(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for NoteIoError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(e) => Some(e),
            Self::Frontmatter(e) => Some(e),
        }
    }
}

impl From<std::io::Error> for NoteIoError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

impl From<FrontmatterError> for NoteIoError {
    fn from(e: FrontmatterError) -> Self {
        Self::Frontmatter(e)
    }
}

/// Read a Markdown note file and split it into frontmatter text and body.
pub fn read_raw(path: &Path) -> Result<RawNote, NoteIoError> {
    Ok(split(&fs::read_to_string(path)?))
}

/// Write a note file: read the on-disk frontmatter (when the file exists),
/// apply `doc`'s tags and body through the render pipeline, write back.
///
/// Existing non-tags YAML is never rewritten — the disk wins over a stale
/// view; a file that has no frontmatter yet gets one generated from `doc`.
/// Every write is re-parsed by [`render`] before it reaches the disk.
pub fn write_note_file(path: &Path, doc: &NoteWrite) -> Result<(), NoteIoError> {
    let raw = if path.exists() {
        read_raw(path)?
    } else {
        RawNote::default()
    };
    let rendered = render(&raw, doc)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, rendered)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::NoteDoc;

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
    fn write_create_generates_canonical_frontmatter() {
        let dir = tempfile::TempDir::new().expect("tempdir");
        let path = dir.path().join("new/note.md");
        write_note_file(&path, &doc(&["a", "b"], "hello\n")).expect("write");
        let on_disk = fs::read_to_string(&path).expect("read");
        assert_eq!(on_disk, "---\ntags:\n- a\n- b\n---\nhello\n");
    }

    #[test]
    fn rewrite_keeps_unknown_keys_byte_for_byte() {
        let dir = tempfile::TempDir::new().expect("tempdir");
        let path = dir.path().join("note.md");
        let original = "---\n# hand-written\npermalink: keep-me\ntags:\n- old\n---\nold body\n";
        fs::write(&path, original).expect("seed");
        write_note_file(&path, &doc(&["new"], "new body\n")).expect("write");
        let on_disk = fs::read_to_string(&path).expect("read");
        assert_eq!(
            on_disk,
            "---\n# hand-written\npermalink: keep-me\ntags:\n- new\n---\nnew body\n"
        );
    }

    #[test]
    fn no_op_write_is_byte_identical() {
        let dir = tempfile::TempDir::new().expect("tempdir");
        let path = dir.path().join("note.md");
        let original = "---\npermalink: keep-me\ntags: [odd, formatting]\n---\nbody\n";
        fs::write(&path, original).expect("seed");
        let raw = read_raw(&path).expect("read");
        let existing =
            crate::frontmatter::parse(raw.frontmatter.as_deref().unwrap()).expect("parses");
        write_note_file(
            &path,
            &NoteWrite {
                frontmatter: existing,
                body: raw.body.clone(),
            },
        )
        .expect("write");
        assert_eq!(fs::read_to_string(&path).expect("read"), original);
    }

    #[test]
    fn read_raw_treats_missing_closer_as_body() {
        let dir = tempfile::TempDir::new().expect("tempdir");
        let path = dir.path().join("note.md");
        fs::write(&path, "---\nno closing fence\n").expect("seed");
        let raw = read_raw(&path).expect("read");
        assert!(raw.frontmatter.is_none());
        assert_eq!(raw.body, "---\nno closing fence\n");
    }
}
