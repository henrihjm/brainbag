//! In-memory note index with normalized substring search.

use std::path::PathBuf;

use crate::graph::Resolver;
use crate::note::Note;

/// One search result.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub path: PathBuf,
    pub title: String,
    pub snippet: String,
    /// Relevance: tokens found in title count 3, tags 2, body 1.
    pub score: usize,
}

/// An in-memory index over all notes, rebuilt by rescanning the store
/// (v1: mtime-driven rescans; revisit if stores outgrow instant scans).
#[derive(Debug, Default)]
pub struct Index {
    notes: Vec<Note>, // sorted by path
    resolver: Resolver,
}

impl Index {
    /// Build an index from notes; they are sorted by path so resolution and
    /// listing are deterministic.
    pub fn build(mut notes: Vec<Note>) -> Self {
        notes.sort_by(|a, b| a.path.cmp(&b.path));
        let resolver = Resolver::new(&notes);
        Self { notes, resolver }
    }

    pub fn len(&self) -> usize {
        self.notes.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.notes.is_empty()
    }

    /// All notes in path order.
    pub fn all(&self) -> &[Note] {
        &self.notes
    }

    /// Look up a note by its store-relative path (exact, or with `.md`).
    pub fn by_path(&self, path: &str) -> Option<&Note> {
        self.notes.iter().find(|n| {
            n.path.to_string_lossy() == path || n.path.to_string_lossy() == format!("{path}.md")
        })
    }

    /// Resolve a wikilink target: permalink → title → path.
    pub fn resolve(&self, target: &str) -> Option<&Note> {
        let path = self.resolver.resolve(target)?;
        self.notes.iter().find(|n| &n.path == path)
    }

    /// Normalized substring search over titles, bodies, and tags.
    ///
    /// Every whitespace-separated token must appear somewhere in the note
    /// (AND semantics). When `tag` is given, only notes carrying that tag
    /// (case-insensitive) are searched. Results cap at 50, best score first.
    pub fn search(&self, query: &str, tag: Option<&str>) -> Vec<SearchHit> {
        let tokens: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        if tokens.is_empty() && tag.is_none() {
            return Vec::new();
        }
        let mut hits: Vec<SearchHit> = self
            .notes
            .iter()
            .filter(|note| {
                tag.is_none_or(|t| note.tags.iter().any(|nt| nt.eq_ignore_ascii_case(t)))
            })
            .filter_map(|note| {
                let score = match_score(note, &tokens)?;
                let snippet = tokens.first().map(|t| note.snippet(t)).unwrap_or_default();
                Some(SearchHit {
                    path: note.path.clone(),
                    title: note.title.clone(),
                    snippet,
                    score,
                })
            })
            .collect();
        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        hits.truncate(50);
        hits
    }
}

/// Score a note against the tokens; `None` when any token is missing.
fn match_score(note: &Note, tokens: &[String]) -> Option<usize> {
    let title_lower = note.title.to_lowercase();
    let body_lower = note.body.to_lowercase();
    let tags_lower: Vec<String> = note.tags.iter().map(|t| t.to_lowercase()).collect();
    let mut score = 0;
    for token in tokens {
        let in_title = title_lower.contains(token);
        let in_tags = tags_lower.iter().any(|t| t.contains(token));
        let in_body = body_lower.contains(token);
        if !in_title && !in_tags && !in_body {
            return None;
        }
        score += usize::from(in_title) * 3 + usize::from(in_tags) * 2 + usize::from(in_body);
    }
    Some(score)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::parse_note;
    use std::time::UNIX_EPOCH;

    const MTIME: std::time::SystemTime = UNIX_EPOCH;

    fn index() -> Index {
        Index::build(vec![
            parse_note(
                "coffee.md".into(),
                "---\ntitle: Coffee\ntype: note\ntags:\n- brewing\n---\n\nPour over provides clarity.\n",
                MTIME,
            ),
            parse_note(
                "tea.md".into(),
                "---\ntitle: Tea\n---\n\nTea leaves and brewing methods.\n",
                MTIME,
            ),
            parse_note(
                "todo.md".into(),
                "---\ntitle: TODO\ntags:\n- brewing\n---\n\nBuy beans.\n",
                MTIME,
            ),
        ])
    }

    #[test]
    fn search_matches_tokens_across_fields() {
        let idx = index();
        // "brewing" hits the tag on coffee/todo (2 each) and the body of tea (1);
        // the tie breaks on title.
        let hits = idx.search("brewing", None);
        assert_eq!(hits.len(), 3);
        assert_eq!(hits[0].title, "Coffee");
        assert_eq!(hits[1].title, "TODO");
        assert_eq!(hits[2].title, "Tea");
        // AND semantics: both tokens must appear.
        let hits = idx.search("pour clarity", None);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "Coffee");
        assert!(hits[0].snippet.contains("clarity"));
    }

    #[test]
    fn search_is_case_insensitive_and_filters_by_tag() {
        let idx = index();
        let hits = idx.search("POUR", None);
        assert_eq!(hits.len(), 1);
        let hits = idx.search("beans", Some("Brewing"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "TODO");
        let hits = idx.search("beans", Some("missing"));
        assert!(hits.is_empty());
    }

    #[test]
    fn empty_query_returns_nothing() {
        let idx = index();
        assert!(idx.search("", None).is_empty());
        assert!(idx.search("   ", None).is_empty());
    }

    #[test]
    fn lookup_by_path_works_with_and_without_extension() {
        let idx = index();
        assert_eq!(idx.by_path("tea.md").unwrap().title, "Tea");
        assert_eq!(idx.by_path("tea").unwrap().title, "Tea");
        assert!(idx.by_path("nope").is_none());
        assert_eq!(idx.len(), 3);
        // Resolution through the index.
        assert_eq!(idx.resolve("tea").unwrap().title, "Tea");
    }
}
