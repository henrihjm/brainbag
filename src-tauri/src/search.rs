//! Full-text search over the vault (spec verification row #3).
//!
//! The corpus is the vault scan itself: every query rescans via
//! [`Vault::list_notes`] and ranks the notes in memory. For a local vault of
//! plain Markdown that is fast, and it can never go stale — external writes
//! from Claude, Cursor, or Obsidian are visible on the next keystroke with no
//! watcher required. A persistent index without file events would silently
//! miss exactly those writes (the spec's "stale list" failure mode), so the
//! incremental index waits for the watcher PR, which supplies the events.
//! Writes through the app are picked up the same way: they land on disk and
//! the next scan sees them.
//!
//! Matching: the query is split on whitespace into tokens; a token matches a
//! note when it is a case-insensitive substring of the title, of any tag, or
//! of the body. A note is a hit when *every* token matches somewhere. Ranking
//! is title > tags > body: the whole query matching the title outranks the
//! whole query matching a tag, which outranks the body; tokens scattered
//! across fields rank at the body tier. Equal ranks keep the scan's
//! path-sorted order.

use serde::Serialize;

use std::cmp::Reverse;

use crate::vault::{Note, Vault, VaultError};

/// Where the whole query matched as a unit, for the UI's match badge.
/// `None` means no single field contains the whole query — either the
/// empty-query listing or tokens scattered across fields.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MatchedField {
    Title,
    Tags,
    Body,
}

/// One search result: the note plus where the query matched.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchHit {
    pub note: Note,
    pub matched_in: Option<MatchedField>,
}

/// Scan `vault` and rank every note against `query`.
///
/// The scan is the refresh: this sees writes made through the app and writes
/// made by any other tool, because it reads the disk. A missing vault is an
/// error (the UI shows its no-vault state), and an empty vault is simply no
/// hits.
pub fn run(vault: &Vault, query: &str) -> Result<Vec<SearchHit>, VaultError> {
    let notes = vault.list_notes()?;
    Ok(rank_notes(&notes, query))
}

/// Rank a path-sorted list of notes against `query` — pure, so tests need no
/// filesystem. Empty or whitespace-only queries list every note in input
/// order; hits are ordered by rank (title > tags > body), stable within a
/// rank.
pub fn rank_notes(notes: &[Note], query: &str) -> Vec<SearchHit> {
    let tokens: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
    if tokens.is_empty() {
        return notes
            .iter()
            .map(|note| SearchHit {
                note: note.clone(),
                matched_in: None,
            })
            .collect();
    }
    let mut ranked: Vec<(u8, SearchHit)> = notes
        .iter()
        .filter_map(|note| rank_note(note, &tokens))
        .collect();
    // Stable sort: notes arrive path-sorted from the scan, so equal ranks
    // keep the deterministic order the sidebar shows.
    ranked.sort_by_key(|(rank, _hit)| Reverse(*rank));
    ranked.into_iter().map(|(_, hit)| hit).collect()
}

/// Best rank of one note for the token list, or `None` when any token is
/// missing from every field. Rank tiers: all tokens in the title (3), all in
/// tags (2), all in the body (1), tokens scattered across fields (1).
fn rank_note(note: &Note, tokens: &[String]) -> Option<(u8, SearchHit)> {
    let title = note.title.to_lowercase();
    let tags: Vec<String> = note.tags.iter().map(|tag| tag.to_lowercase()).collect();
    let body = note.body.to_lowercase();
    let in_title = |token: &str| title.contains(token);
    let in_tags = |token: &str| tags.iter().any(|tag| tag.contains(token));
    let in_body = |token: &str| body.contains(token);

    let every_token = |matches: &dyn Fn(&str) -> bool| tokens.iter().all(|token| matches(token));
    if !tokens
        .iter()
        .all(|token| in_title(token) || in_tags(token) || in_body(token))
    {
        return None;
    }

    let (rank, matched_in) = if every_token(&in_title) {
        (3, Some(MatchedField::Title))
    } else if every_token(&in_tags) {
        (2, Some(MatchedField::Tags))
    } else if every_token(&in_body) {
        (1, Some(MatchedField::Body))
    } else {
        (1, None)
    };
    Some((
        rank,
        SearchHit {
            note: note.clone(),
            matched_in,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(path: &str, title: &str, tags: &[&str], body: &str) -> Note {
        Note {
            path: path.to_string(),
            title: title.to_string(),
            tags: tags.iter().map(|t| t.to_string()).collect(),
            body: body.to_string(),
            updated_at: 0,
        }
    }

    fn paths(hits: &[SearchHit]) -> Vec<&str> {
        hits.iter().map(|hit| hit.note.path.as_str()).collect()
    }

    #[test]
    fn single_token_finds_title_tag_and_body_matches() {
        let notes = [
            note("a.md", "Rust migration plan", &[], "nothing here"),
            note("b.md", "unrelated title", &["rust"], "nothing here"),
            note("c.md", "unrelated title", &[], "the rust compiler"),
        ];
        let hits = rank_notes(&notes, "rust");
        assert_eq!(paths(&hits), ["a.md", "b.md", "c.md"]);
        assert_eq!(hits[0].matched_in, Some(MatchedField::Title));
        assert_eq!(hits[1].matched_in, Some(MatchedField::Tags));
        assert_eq!(hits[2].matched_in, Some(MatchedField::Body));
    }

    #[test]
    fn empty_query_lists_every_note_in_scan_order() {
        let notes = [
            note("a.md", "Alpha", &[], ""),
            note("b.md", "Beta", &["x"], ""),
        ];
        let hits = rank_notes(&notes, "");
        assert_eq!(paths(&hits), ["a.md", "b.md"]);
        assert!(hits.iter().all(|hit| hit.matched_in.is_none()));
    }

    #[test]
    fn whitespace_only_query_behaves_like_the_empty_query() {
        let notes = [note("a.md", "Alpha", &[], "")];
        let hits = rank_notes(&notes, "  \t ");
        assert_eq!(paths(&hits), ["a.md"]);
        assert!(hits.iter().all(|hit| hit.matched_in.is_none()));
    }

    #[test]
    fn no_hit_returns_an_empty_list() {
        let notes = [note("a.md", "Alpha", &[], "bravo")];
        assert!(rank_notes(&notes, "zebra").is_empty());
    }
}
