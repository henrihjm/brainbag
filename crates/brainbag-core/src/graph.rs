//! The note graph: wikilink + relation edges resolved against the index.
//!
//! Resolution order per the pinned contract: permalink → title → path.
//! Matches are case-insensitive (human tolerance, Obsidian-style); on
//! duplicate keys the path-sorted first note wins, deterministically.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::PathBuf;

use crate::note::{LinkKind, Note};

/// Resolved and unresolved outgoing references for one note.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct NoteRefs {
    /// Wikilink targets resolved to note paths (deduped, sorted).
    pub out_links: Vec<PathBuf>,
    /// Wikilink targets that match no note (deduped, sorted).
    pub unresolved: Vec<String>,
}

/// A node in the JSON graph.
#[derive(Debug, Clone, PartialEq)]
pub struct GraphNode {
    pub path: PathBuf,
    pub title: String,
    pub permalink: Option<String>,
    /// In-degree + out-degree, for sizing in the UI.
    pub degree: usize,
}

/// A directed edge between two note paths.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct GraphEdge {
    pub from: PathBuf,
    pub to: PathBuf,
    /// `relates_to`, `links_to`, or a custom relation type.
    pub relation: String,
}

/// Lookup maps for wikilink resolution, keyed case-insensitively.
#[derive(Debug, Default)]
pub struct Resolver {
    by_permalink: HashMap<String, PathBuf>,
    by_title: HashMap<String, PathBuf>,
    by_path: HashMap<String, PathBuf>,
}

impl Resolver {
    /// Build resolution maps from path-sorted notes; on key collisions the
    /// first note in path order wins.
    pub fn new(notes: &[Note]) -> Self {
        let mut sorted: Vec<&Note> = notes.iter().collect();
        sorted.sort_by(|a, b| a.path.cmp(&b.path));
        let mut resolver = Self::default();
        for note in sorted {
            let path = note.path.clone();
            if let Some(permalink) = &note.permalink {
                resolver
                    .by_permalink
                    .entry(permalink.to_lowercase())
                    .or_insert(path.clone());
            }
            resolver
                .by_title
                .entry(note.title.to_lowercase())
                .or_insert(path.clone());
            let rel = path.to_string_lossy().to_string();
            resolver.by_path.entry(rel.clone()).or_insert(path.clone());
            // Path stems resolve too (`[[folder/note]]` and `[[note]]`).
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                resolver.by_path.entry(stem.to_lowercase()).or_insert(path);
            }
        }
        resolver
    }

    /// Resolve a raw wikilink target (alias text already stripped) to a note
    /// path: permalink, then title, then path/stem.
    pub fn resolve(&self, target: &str) -> Option<&PathBuf> {
        let key = target.trim().to_lowercase();
        self.by_permalink
            .get(&key)
            .or_else(|| self.by_title.get(&key))
            .or_else(|| self.by_path.get(&key))
    }
}

/// Resolve every note's outgoing links.
pub fn resolve_links(notes: &[Note]) -> BTreeMap<PathBuf, NoteRefs> {
    let resolver = Resolver::new(notes);
    notes
        .iter()
        .map(|note| {
            let mut refs = NoteRefs::default();
            for link in &note.links {
                let resolved = resolver.resolve(&link.target).cloned();
                match resolved {
                    Some(path) => {
                        if !refs.out_links.contains(&path) {
                            refs.out_links.push(path);
                        }
                    }
                    None => {
                        if !refs.unresolved.contains(&link.target) {
                            refs.unresolved.push(link.target.clone());
                        }
                    }
                }
            }
            refs.out_links.sort();
            refs.unresolved.sort();
            (note.path.clone(), refs)
        })
        .collect()
}

/// Build the graph (nodes + directed edges) for the JSON API.
pub fn build_graph(notes: &[Note]) -> (Vec<GraphNode>, Vec<GraphEdge>) {
    let resolver = Resolver::new(notes);
    let mut nodes: Vec<GraphNode> = notes
        .iter()
        .map(|note| GraphNode {
            path: note.path.clone(),
            title: note.title.clone(),
            permalink: note.permalink.clone(),
            degree: 0,
        })
        .collect();
    let mut degrees: HashMap<PathBuf, usize> = HashMap::new();

    let mut edges: BTreeSet<GraphEdge> = BTreeSet::new();
    for note in notes {
        // Explicit relation lines carry their type; prose links are links_to.
        for rel in &note.relations {
            if let Some(to) = resolver.resolve(&rel.target) {
                edges.insert(GraphEdge {
                    from: note.path.clone(),
                    to: to.clone(),
                    relation: rel.relation_type.clone(),
                });
            }
        }
        for link in &note.links {
            if link.kind != LinkKind::Prose {
                continue; // relation lines already added above
            }
            if let Some(to) = resolver.resolve(&link.target) {
                edges.insert(GraphEdge {
                    from: note.path.clone(),
                    to: to.clone(),
                    relation: "links_to".to_string(),
                });
            }
        }
    }

    for edge in &edges {
        *degrees.entry(edge.from.clone()).or_default() += 1;
        *degrees.entry(edge.to.clone()).or_default() += 1;
    }
    for node in &mut nodes {
        node.degree = degrees.get(&node.path).copied().unwrap_or(0);
    }

    (nodes, edges.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::parse_note;
    use std::time::UNIX_EPOCH;

    const MTIME: std::time::SystemTime = UNIX_EPOCH;

    fn note(path: &str, raw: &str) -> Note {
        parse_note(PathBuf::from(path), raw, MTIME)
    }

    fn notes() -> Vec<Note> {
        vec![
            note(
                "coffee.md",
                "---\ntitle: Coffee\ntype: note\npermalink: coffee\n---\n\n- relates_to [[Tea]]\nProse [[Cocoa]] here.\n",
            ),
            note(
                "tea.md",
                "---\ntitle: Tea\ntype: note\n---\n\nBacklink prose to [[coffee]].\n- mentions [[Missing Note]]\n",
            ),
            note("cocoa.md", "---\ntitle: Cocoa\n---\n\nNo links.\n"),
        ]
    }

    #[test]
    fn resolver_resolves_by_permalink_title_and_path() {
        let ns = notes();
        let resolver = Resolver::new(&ns);
        // Permalink.
        assert_eq!(
            resolver.resolve("coffee"),
            Some(&PathBuf::from("coffee.md"))
        );
        // Title (case-insensitive).
        assert_eq!(resolver.resolve("TEA"), Some(&PathBuf::from("tea.md")));
        // Path stem.
        assert_eq!(
            resolver.resolve("cocoa.md"),
            Some(&PathBuf::from("cocoa.md"))
        );
        assert_eq!(resolver.resolve("nope"), None);
    }

    #[test]
    fn graph_has_expected_nodes_and_edges() {
        let (nodes, edges) = build_graph(&notes());
        assert_eq!(nodes.len(), 3);
        // coffee -relates_to-> tea, coffee -links_to-> cocoa, tea -links_to-> coffee.
        assert_eq!(edges.len(), 3);
        assert!(edges.contains(&GraphEdge {
            from: "coffee.md".into(),
            to: "tea.md".into(),
            relation: "relates_to".into(),
        }));
        assert!(edges.contains(&GraphEdge {
            from: "coffee.md".into(),
            to: "cocoa.md".into(),
            relation: "links_to".into(),
        }));
        assert!(edges.contains(&GraphEdge {
            from: "tea.md".into(),
            to: "coffee.md".into(),
            relation: "links_to".into(),
        }));
        // Degrees: coffee in+out = 3, tea = 2, cocoa = 1.
        let degrees: Vec<(String, usize)> =
            nodes.iter().map(|n| (n.title.clone(), n.degree)).collect();
        assert_eq!(
            degrees,
            vec![
                ("Coffee".to_string(), 3),
                ("Tea".to_string(), 2),
                ("Cocoa".to_string(), 1)
            ]
        );
    }

    #[test]
    fn unresolved_targets_are_reported_per_note() {
        let refs = resolve_links(&notes());
        let tea = &refs[&PathBuf::from("tea.md")];
        assert_eq!(tea.out_links, vec![PathBuf::from("coffee.md")]);
        assert_eq!(tea.unresolved, vec!["Missing Note".to_string()]);
    }

    #[test]
    fn first_path_sorted_note_wins_key_collisions() {
        let ns = vec![
            note("b.md", "---\ntitle: Dup\n---\n\nb\n"),
            note("a.md", "---\ntitle: Dup\n---\n\na\n"),
        ];
        let resolver = Resolver::new(&ns);
        assert_eq!(resolver.resolve("dup"), Some(&PathBuf::from("a.md")));
    }
}
