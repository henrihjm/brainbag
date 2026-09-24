//! The per-note three-way merge engine — the sync spec's conflict policy in
//! code.
//!
//! One note, three versions (base, local, remote), one resolution that never
//! blocks a sync cycle and never loses content by default. The policy, from
//! the spec's conflict table:
//!
//! | Case                                   | Resolution                          |
//! |----------------------------------------|-------------------------------------|
//! | Body edits, non-overlapping            | diff3 merges both.                  |
//! | Body edits, same lines                 | Keep both: local first, then remote, in paired HTML-comment markers. |
//! | Frontmatter, same key changed on both  | Remote (upstream) wins; key order and unknown keys preserved. |
//! | Title / permalink changed on both      | Remote wins — identity keys resolve one way. |
//! | Deleted on one side, edited on other   | Edit wins — the note is resurrected. |
//! | Deleted on both sides                  | Stays deleted.                      |
//!
//! Byte-preservation follows the crate's round-trip contract wherever a
//! resolution *can* be a verbatim side: when only one side changed (or sides
//! agree byte-for-byte), that side's bytes pass through untouched — no
//! re-serialization. Only when both sides changed the same region does the
//! engine reconstruct, and then it preserves structure (keys, values, order),
//! not formatting.
//!
//! `None` content means "the file is not there": deleted when a base exists,
//! and merely absent on the other side when it doesn't (the join flow).

use serde_yaml::Mapping;

use crate::frontmatter::split;

/// Paired HTML-comment markers around a keep-both region. HTML comments
/// render invisibly in Markdown, so a note resolved with diagnostics stays
/// presentable; the exact strings are what `status`/`doctor` grep for.
pub const KEEP_BOTH_BEGIN: &str =
    "<!-- brainbag:merge-conflict begin (keep-both: local first, remote second) -->";
pub const KEEP_BOTH_SPLIT: &str =
    "<!-- brainbag:merge-conflict split (local above, remote below) -->";
pub const KEEP_BOTH_END: &str = "<!-- brainbag:merge-conflict end -->";

/// Identity keys of a note. They resolve one way — remote wins — and are
/// surfaced on their own because a changed title/permalink can dangle
/// wikilinks, which `doctor` reports.
pub const IDENTITY_KEYS: [&str; 2] = ["title", "permalink"];

/// What a recorded conflict was about. The caller (state file, `status`,
/// `doctor`) renders these; the engine only reports honestly.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConflictKind {
    /// Both sides edited the same body lines; keep-both markers inserted.
    KeepBothBody,
    /// A non-identity frontmatter key changed on both sides; remote won.
    FrontmatterKey,
    /// Title or permalink changed on both sides; remote won.
    IdentityKey,
    /// Deleted on one side, edited on the other; the edit was resurrected.
    Resurrected,
    /// Both sides changed the frontmatter but a side does not parse; the
    /// whole note was preserved inside keep-both markers instead of guessing.
    UnparseableFrontmatter,
}

/// One surfaced conflict: what kind, and the frontmatter key when it is
/// about one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conflict {
    pub kind: ConflictKind,
    pub key: Option<String>,
}

/// The resolution for one note.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MergedNote {
    /// The merged file content, or `None` when the merge resolves to "the
    /// note stays deleted".
    pub content: Option<String>,
    /// Conflicts the policy surfaced; empty when the merge is invisible.
    pub conflicts: Vec<Conflict>,
}

/// True when the content carries an unresolved keep-both block. The sync
/// invariant "never leave conflict markers without a matching status entry"
/// is enforced by pairing this scan with the `conflicts` list.
pub fn has_pending_markers(content: &str) -> bool {
    content.contains(KEEP_BOTH_BEGIN) && content.contains(KEEP_BOTH_END)
}

/// Merge one note three-way. `None` = the file is absent on that side
/// (deleted when a base exists; simply not present on the other machine in
/// the join flow, where there is no common base).
pub fn merge_note(base: Option<&str>, local: Option<&str>, remote: Option<&str>) -> MergedNote {
    let mut conflicts = Vec::new();
    let content = resolve(base, local, remote, &mut conflicts);
    MergedNote { content, conflicts }
}

/// The note-level decision ladder. Fast paths compare whole-file bytes so a
/// one-sided change passes through verbatim; only a genuine two-sided edit
/// reaches the structural merge.
fn resolve(
    base: Option<&str>,
    local: Option<&str>,
    remote: Option<&str>,
    conflicts: &mut Vec<Conflict>,
) -> Option<String> {
    match (base, local, remote) {
        // Deleted (or absent) on both sides: stays deleted, no diagnostics.
        (_, None, None) => None,
        // Sides converged byte-for-byte: nothing to merge, nothing to flag.
        (_, Some(l), Some(r)) if l == r => Some(l.to_string()),
        (Some(b), Some(l), None) => {
            if l == b {
                // Remote deleted it, local never touched it: a clean delete.
                None
            } else {
                // Edit wins over delete — a knowledge store never loses
                // content by default.
                conflicts.push(Conflict {
                    kind: ConflictKind::Resurrected,
                    key: None,
                });
                Some(l.to_string())
            }
        }
        (Some(b), None, Some(r)) => {
            if r == b {
                None
            } else {
                conflicts.push(Conflict {
                    kind: ConflictKind::Resurrected,
                    key: None,
                });
                Some(r.to_string())
            }
        }
        // No common base, note exists on one side only: it is an addition,
        // not a collision — take it verbatim.
        (None, Some(l), None) => Some(l.to_string()),
        (None, None, Some(r)) => Some(r.to_string()),
        (Some(_), Some(_), Some(_)) => {
            if local == base {
                // Only remote changed: its bytes verbatim.
                return remote.map(str::to_string);
            }
            if remote == base {
                // Only local changed: its bytes verbatim.
                return local.map(str::to_string);
            }
            Some(merge_raw(
                base.unwrap(),
                local.unwrap(),
                remote.unwrap(),
                conflicts,
            ))
        }
        // Join collision: no common base, note on both sides, different
        // bytes. An empty base gives exactly the join semantics: empty
        // frontmatter skeleton (remote additions first), whole-body
        // keep-both.
        (None, Some(l), Some(r)) => Some(merge_raw("", l, r, conflicts)),
    }
}

/// Structural merge of three full texts: frontmatter as a structured unit,
/// body as diff3.
fn merge_raw(base: &str, local: &str, remote: &str, conflicts: &mut Vec<Conflict>) -> String {
    let b = split(base);
    let l = split(local);
    let r = split(remote);
    match merge_frontmatter(
        b.frontmatter.as_deref(),
        l.frontmatter.as_deref(),
        r.frontmatter.as_deref(),
        conflicts,
    ) {
        Ok(fm) => {
            let body = merge_bodies(&b.body, &l.body, &r.body, conflicts);
            assemble(fm.as_deref(), &body)
        }
        // Frontmatter we cannot parse cannot be merged structurally. The
        // never-blocks, never-loses resolution: keep both whole notes inside
        // the paired markers (fences included, demoted to literal text) and
        // surface it loudly.
        Err(()) => {
            conflicts.push(Conflict {
                kind: ConflictKind::UnparseableFrontmatter,
                key: None,
            });
            keep_both(
                local.lines().map(String::from),
                remote.lines().map(String::from),
            )
        }
    }
}

/// Frontmatter resolution. Byte-passthrough when a side is untouched or both
/// agree; an ordered structural merge only when both sides changed the same
/// frontmatter differently. `Ok(None)` = no frontmatter in the output.
fn merge_frontmatter(
    base: Option<&str>,
    local: Option<&str>,
    remote: Option<&str>,
    conflicts: &mut Vec<Conflict>,
) -> Result<Option<String>, ()> {
    if local == remote {
        // Both sides converged (including both-removed): pass those bytes
        // through. When they differ only in formatting from base, upstream
        // formatting wins.
        return Ok(local.map(str::to_string));
    }
    if local == base {
        return Ok(remote.map(str::to_string));
    }
    if remote == base {
        return Ok(local.map(str::to_string));
    }

    // Both sides changed the frontmatter differently: structural merge.
    let bm = parse_map(base)?;
    let lm = parse_map(local)?;
    let rm = parse_map(remote)?;
    let merged = merge_mappings(bm, lm, rm, conflicts);
    if merged.is_empty() {
        return Ok(None);
    }
    serde_yaml::to_string(&merged).map(Some).map_err(|_| ())
}

/// Ordered three-way mapping merge. Key order: base keys in base order,
/// then keys first appearing in remote, then in local — deterministic, and
/// every source's own relative order is preserved. Per key: unchanged side
/// yields, one changed side wins, both changed → remote (upstream) wins,
/// with a conflict record (identity keys get their own kind).
fn merge_mappings(
    base: Mapping,
    local: Mapping,
    remote: Mapping,
    conflicts: &mut Vec<Conflict>,
) -> Mapping {
    let mut order: Vec<serde_yaml::Value> = Vec::new();
    for m in [&base, &remote, &local] {
        for k in m.keys() {
            if !order.contains(k) {
                order.push(k.clone());
            }
        }
    }
    let mut out = Mapping::new();
    for key in order {
        let b = base.get(&key);
        let l = local.get(&key);
        let r = remote.get(&key);
        let local_changed = l != b;
        let remote_changed = r != b;
        // Missing on the unchanged side = deletion applies; missing on the
        // changed side vs an edit = edit wins (never lose by default).
        let value = if !local_changed {
            r.cloned()
        } else if !remote_changed {
            l.cloned()
        } else {
            r.cloned()
        };
        if local_changed && remote_changed && l != r {
            let name = key.as_str().map(str::to_string);
            let kind = if name.as_deref().is_some_and(|n| IDENTITY_KEYS.contains(&n)) {
                ConflictKind::IdentityKey
            } else {
                ConflictKind::FrontmatterKey
            };
            conflicts.push(Conflict { kind, key: name });
        }
        if let Some(v) = value {
            out.insert(key, v);
        }
    }
    out
}

/// Body resolution: classic diff3 over lines. Stable regions pass through;
/// one-sided hunks apply cleanly; overlapping change groups compare the two
/// sides' renditions — equal collapses, different becomes a keep-both block.
/// An unchanged body passes through byte-for-byte.
fn merge_bodies(base: &str, local: &str, remote: &str, conflicts: &mut Vec<Conflict>) -> String {
    let bl: Vec<&str> = base.lines().collect();
    let hl = diff_hunks(&bl, &local.lines().collect::<Vec<_>>());
    let hr = diff_hunks(&bl, &remote.lines().collect::<Vec<_>>());
    if hl.is_empty() && hr.is_empty() {
        return base.to_string();
    }

    let mut out: Vec<String> = Vec::new();
    let mut pos = 0usize; // base lines emitted so far
    for group in group_hunks(&hl, &hr) {
        out.extend(bl[pos..group.start].iter().map(|l| (*l).to_string()));
        if group.local.is_empty() {
            for h in &group.remote {
                out.extend(h.lines.iter().cloned());
            }
        } else if group.remote.is_empty() {
            for h in &group.local {
                out.extend(h.lines.iter().cloned());
            }
        } else {
            let local_rend = rendition(&bl[group.start..group.end], &group.local, group.start);
            let remote_rend = rendition(&bl[group.start..group.end], &group.remote, group.start);
            if local_rend == remote_rend {
                out.extend(local_rend);
            } else {
                conflicts.push(Conflict {
                    kind: ConflictKind::KeepBothBody,
                    key: None,
                });
                out.push(KEEP_BOTH_BEGIN.to_string());
                out.extend(local_rend);
                out.push(KEEP_BOTH_SPLIT.to_string());
                out.extend(remote_rend);
                out.push(KEEP_BOTH_END.to_string());
            }
        }
        pos = group.end;
    }
    out.extend(bl[pos..].iter().map(|l| (*l).to_string()));

    if out.is_empty() {
        String::new()
    } else {
        let mut joined = out.join("\n");
        joined.push('\n');
        joined
    }
}

fn keep_both(
    local_lines: impl Iterator<Item = String>,
    remote_lines: impl Iterator<Item = String>,
) -> String {
    let mut out = vec![KEEP_BOTH_BEGIN.to_string()];
    out.extend(local_lines);
    out.push(KEEP_BOTH_SPLIT.to_string());
    out.extend(remote_lines);
    out.push(KEEP_BOTH_END.to_string());
    out.join("\n") + "\n"
}

/// The raw YAML text between the fences as an ordered mapping. Empty/absent
/// frontmatter is an empty mapping; anything that is not a mapping (or not
/// YAML) is an error — the caller refuses to guess.
fn parse_map(frontmatter: Option<&str>) -> Result<Mapping, ()> {
    match frontmatter {
        None => Ok(Mapping::new()),
        Some(text) if text.trim().is_empty() => Ok(Mapping::new()),
        Some(text) => serde_yaml::from_str::<Mapping>(text).map_err(|_| ()),
    }
}

/// Fences + frontmatter text + body, or just the body when there is none.
fn assemble(frontmatter: Option<&str>, body: &str) -> String {
    match frontmatter {
        Some(fm) if !fm.is_empty() => format!("---\n{fm}---\n{body}"),
        _ => body.to_string(),
    }
}

// ---------------------------------------------------------------------------
// diff3 grouping
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
struct Hunk {
    /// Index of the first base line the hunk replaces.
    base_start: usize,
    /// How many base lines the hunk replaces (0 for a pure insertion).
    base_len: usize,
    /// Replacement lines from the side.
    lines: Vec<String>,
}

impl Hunk {
    fn end(&self) -> usize {
        self.base_start + self.base_len
    }
}

/// A maximal cluster of overlapping base↔local and base↔remote hunks, in
/// base coordinates.
struct Group {
    start: usize,
    end: usize,
    local: Vec<Hunk>,
    remote: Vec<Hunk>,
}

/// Whether hunk `h` falls inside the group span `[gs, ge)`. Pure insertions
/// conflict only at the same anchor or strictly inside a replaced span — an
/// insertion at a span edge has a deterministic order (before/after).
fn overlaps_span(h: &Hunk, gs: usize, ge: usize) -> bool {
    let (hs, he) = (h.base_start, h.end());
    if gs == ge {
        // Span is itself a pure insertion.
        if hs == he {
            return hs == gs;
        }
        return gs > hs && gs < he;
    }
    if hs == he {
        return hs > gs && hs < ge;
    }
    hs < ge && gs < he
}

/// Cluster the two hunk lists (each sorted, non-overlapping — Myers output)
/// into conflict groups. Disjoint hunks stay separate and are visited in
/// base order; a pure insertion anchored where a replacement starts is
/// emitted before it.
fn group_hunks(hl: &[Hunk], hr: &[Hunk]) -> Vec<Group> {
    let mut groups = Vec::new();
    let (mut i, mut j) = (0usize, 0usize);
    while i < hl.len() || j < hr.len() {
        // Seed: the earlier-starting hunk; on a start tie, a pure insertion
        // seeds first (its lines anchor before the base line a replacement
        // starts at).
        let seed_local = if j >= hr.len() {
            true
        } else if i >= hl.len() {
            false
        } else {
            let (ls, rs) = (hl[i].base_start, hr[j].base_start);
            if ls != rs {
                ls < rs
            } else {
                // Start tie: a pure insertion anchors before a replacement
                // that starts at the same base line. (Two insertions or two
                // replacements at the same start overlap and group anyway,
                // so their seed order is irrelevant.)
                hl[i].base_len == 0 && hr[j].base_len != 0
            }
        };
        let seed = if seed_local { &hl[i] } else { &hr[j] };
        let mut group = Group {
            start: seed.base_start,
            end: seed.end(),
            local: Vec::new(),
            remote: Vec::new(),
        };
        if seed_local {
            group.local.push(hl[i].clone());
            i += 1;
        } else {
            group.remote.push(hr[j].clone());
            j += 1;
        }
        // Absorb every hunk from either side that overlaps the growing span.
        loop {
            let mut absorbed = false;
            if i < hl.len() && overlaps_span(&hl[i], group.start, group.end) {
                group.end = group.end.max(hl[i].end());
                group.local.push(hl[i].clone());
                i += 1;
                absorbed = true;
            }
            if j < hr.len() && overlaps_span(&hr[j], group.start, group.end) {
                group.end = group.end.max(hr[j].end());
                group.remote.push(hr[j].clone());
                j += 1;
                absorbed = true;
            }
            if !absorbed {
                break;
            }
        }
        groups.push(group);
    }
    groups
}

/// The side's rendition of a base span: stable lines with each of the side's
/// hunks applied.
fn rendition(base_span: &[&str], hunks: &[Hunk], group_start: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    for h in hunks {
        let s = h.base_start - group_start;
        out.extend(base_span[pos..s].iter().map(|l| (*l).to_string()));
        out.extend(h.lines.iter().cloned());
        pos = s + h.base_len;
    }
    out.extend(base_span[pos..].iter().map(|l| (*l).to_string()));
    out
}

// ---------------------------------------------------------------------------
// Myers diff (O(ND)), producing base-anchored replace hunks
// ---------------------------------------------------------------------------

/// Minimal edit script between two line sequences as a sorted list of
/// replace hunks. Adjacent delete/insert steps merge into one hunk.
fn diff_hunks(a: &[&str], b: &[&str]) -> Vec<Hunk> {
    let (n, m) = (a.len(), b.len());
    if n == 0 && m == 0 {
        return Vec::new();
    }
    if n == 0 {
        return vec![Hunk {
            base_start: 0,
            base_len: 0,
            lines: b.iter().map(|l| (*l).to_string()).collect(),
        }];
    }
    if m == 0 {
        return vec![Hunk {
            base_start: 0,
            base_len: n,
            lines: Vec::new(),
        }];
    }

    let max = n + m;
    let off = max; // diagonal k ∈ [-max, max] → index k + off
    let mut v = vec![0usize; 2 * max + 1];
    let mut trace: Vec<Vec<usize>> = Vec::with_capacity(max + 1);
    let mut finish = None;
    for d in 0..=max {
        trace.push(v.clone()); // V as it stood after step d-1
        let di = d as isize;
        // k steps by 2: an edit script of length d always ends on a diagonal
        // k ≡ d (mod 2). Visiting the wrong parity reads stale V entries
        // from two steps back and corrupts the script.
        for k in (-di..=di).rev().step_by(2) {
            let idx = (k + off as isize) as usize;
            let mut x = if k == -di || (k != di && v[idx - 1] < v[idx + 1]) {
                v[idx + 1] // down-move: insertion from b
            } else {
                v[idx - 1] + 1 // right-move: deletion from a
            };
            let mut y = (x as isize - k) as usize;
            while x < n && y < m && a[x] == b[y] {
                x += 1;
                y += 1;
            }
            v[idx] = x;
            if x == n && y == m {
                finish = Some(d);
                break;
            }
        }
        if finish.is_some() {
            break;
        }
    }
    let d_max = finish.expect("non-empty inputs always finish within n+m");

    // Backtrack the traced path into steps, then reverse into forward order.
    #[derive(Debug, PartialEq, Eq)]
    enum Step {
        Match,
        Del(usize),
        Ins { anchor: usize, line: String },
    }
    let mut steps: Vec<Step> = Vec::new();
    let (mut x, mut y) = (n, m);
    for d in (1..=d_max).rev() {
        let vprev = &trace[d];
        let k = x as isize - y as isize;
        let di = d as isize;
        let down = k == -di
            || (k != di && {
                let idx = (k + off as isize) as usize;
                vprev[idx - 1] < vprev[idx + 1]
            });
        let prev_k = if down { k + 1 } else { k - 1 };
        let prev_x = vprev[(prev_k + off as isize) as usize];
        let prev_y = (prev_x as isize - prev_k) as usize;

        // Snake (diagonal matches) in reverse: from (x, y) back to the point
        // just after the move.
        let (mx, my) = if down {
            (prev_x, prev_y + 1)
        } else {
            (prev_x + 1, prev_y)
        };
        let (mut sx, mut sy) = (x, y);
        while sx > mx && sy > my {
            sx -= 1;
            sy -= 1;
            steps.push(Step::Match);
        }
        if down {
            steps.push(Step::Ins {
                anchor: prev_x,
                line: b[prev_y].to_string(),
            });
        } else {
            steps.push(Step::Del(prev_x));
        }
        x = prev_x;
        y = prev_y;
    }
    // Remaining diagonal from the origin (d == 0 tail).
    while x > 0 && y > 0 {
        x -= 1;
        y -= 1;
        steps.push(Step::Match);
    }
    steps.reverse();

    // Group consecutive non-match steps into hunks.
    let mut hunks: Vec<Hunk> = Vec::new();
    for step in steps {
        match step {
            Step::Match => {}
            Step::Del(idx) => {
                match hunks.last_mut() {
                    // A linear path's non-match steps are always contiguous.
                    Some(h) if h.end() == idx => h.base_len += 1,
                    _ => hunks.push(Hunk {
                        base_start: idx,
                        base_len: 1,
                        lines: Vec::new(),
                    }),
                }
            }
            Step::Ins { anchor, line } => match hunks.last_mut() {
                Some(h) if h.end() == anchor => h.lines.push(line),
                _ => hunks.push(Hunk {
                    base_start: anchor,
                    base_len: 0,
                    lines: vec![line],
                }),
            },
        }
    }
    hunks
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merged(base: &str, local: &str, remote: &str) -> MergedNote {
        merge_note(Some(base), Some(local), Some(remote))
    }

    #[test]
    fn non_overlapping_body_edits_merge_both() {
        let out = merged("a\nb\nc\n", "a\nB2\nc\n", "a\nb\nC3\n");
        assert_eq!(out.content.as_deref(), Some("a\nB2\nC3\n"));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn same_line_edits_keep_both_local_first() {
        let out = merged("a\nb\nc\n", "a\nLOCAL\nc\n", "a\nREMOTE\nc\n");
        let content = out.content.unwrap();
        assert_eq!(
            content,
            format!("a\n{KEEP_BOTH_BEGIN}\nLOCAL\n{KEEP_BOTH_SPLIT}\nREMOTE\n{KEEP_BOTH_END}\nc\n")
        );
        assert_eq!(out.conflicts.len(), 1);
        assert_eq!(out.conflicts[0].kind, ConflictKind::KeepBothBody);
        assert!(has_pending_markers(&content));
    }

    #[test]
    fn frontmatter_same_key_resolves_remote_order_preserved() {
        let base =
            "---\ntitle: T\npermalink: p\ncreated: c\nupdated: old\ncustom: keep\n---\nbody\n";
        let local = base.replace("updated: old", "updated: local-version");
        let remote = base.replace("updated: old", "updated: remote-version");
        let out = merged(base, &local, &remote);
        let content = out.content.unwrap();
        // Value: remote wins. Order and unknown keys: preserved.
        let fm = split(&content).frontmatter.unwrap();
        let keys: Vec<String> = serde_yaml::from_str::<serde_yaml::Mapping>(&fm)
            .unwrap()
            .into_iter()
            .map(|(k, _)| k.as_str().unwrap().to_string())
            .collect();
        assert_eq!(keys, ["title", "permalink", "created", "updated", "custom"]);
        assert!(fm.contains("updated: remote-version"));
        assert!(fm.contains("custom: keep"));
        assert_eq!(out.conflicts.len(), 1);
        assert_eq!(out.conflicts[0].kind, ConflictKind::FrontmatterKey);
        assert_eq!(out.conflicts[0].key.as_deref(), Some("updated"));
    }

    #[test]
    fn identity_keys_resolve_remote() {
        let base = "---\ntitle: T\npermalink: p\n---\nbody\n";
        let local = "---\ntitle: Local\npermalink: local\n---\nbody\n";
        let remote = "---\ntitle: Remote\npermalink: remote\n---\nbody\n";
        let out = merged(base, local, remote);
        let content = out.content.unwrap();
        assert!(content.contains("title: Remote"));
        assert!(content.contains("permalink: remote"));
        let kinds: Vec<_> = out.conflicts.iter().map(|c| c.kind).collect();
        assert_eq!(
            kinds,
            [ConflictKind::IdentityKey, ConflictKind::IdentityKey]
        );
    }

    #[test]
    fn delete_vs_edit_resurrects_both_directions() {
        let base = "content v1\n";
        let local_edited = "content v2\n";
        // Local deleted, remote edited → remote's edit survives.
        let out = merge_note(Some(base), None, Some(local_edited));
        assert_eq!(out.content.as_deref(), Some("content v2\n"));
        assert_eq!(out.conflicts[0].kind, ConflictKind::Resurrected);
        // Local edited, remote deleted → local's edit survives.
        let out = merge_note(Some(base), Some(local_edited), None);
        assert_eq!(out.content.as_deref(), Some("content v2\n"));
        assert_eq!(out.conflicts[0].kind, ConflictKind::Resurrected);
    }

    #[test]
    fn delete_vs_delete_stays_deleted() {
        let out = merge_note(Some("content\n"), None, None);
        assert_eq!(out.content, None);
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn clean_delete_when_one_side_deleted_other_untouched() {
        let base = "content v1\n";
        assert_eq!(merge_note(Some(base), Some(base), None).content, None);
        assert!(merge_note(Some(base), Some(base), None)
            .conflicts
            .is_empty());
        assert_eq!(merge_note(Some(base), None, Some(base)).content, None);
    }

    #[test]
    fn join_collision_keeps_both_bodies() {
        let local = "---\ntitle: T\nlocal-key: 1\n---\nlocal body\n";
        let remote = "---\ntitle: T\nremote-key: 2\n---\nremote body\n";
        let out = merge_note(None, Some(local), Some(remote));
        let content = out.content.unwrap();
        assert!(content.contains(KEEP_BOTH_BEGIN));
        assert!(content.contains("local body"));
        assert!(content.contains("remote body"));
        // Frontmatter keys from both sides survive; conflicting keys resolve
        // to remote. Key order: remote additions first, then local.
        let fm = split(&content).frontmatter.unwrap();
        let keys: Vec<String> = serde_yaml::from_str::<serde_yaml::Mapping>(&fm)
            .unwrap()
            .into_iter()
            .map(|(k, _)| k.as_str().unwrap().to_string())
            .collect();
        assert_eq!(keys, ["title", "remote-key", "local-key"]);
    }

    #[test]
    fn join_identical_notes_is_silent() {
        let note = "---\ntitle: T\n---\nbody\n";
        let out = merge_note(None, Some(note), Some(note));
        assert_eq!(out.content.as_deref(), Some(note));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn one_side_untouched_passes_other_side_bytes_through() {
        let base = "---\ntitle: T\n---\nbody\n";
        let edited = "---\ntitle: T\n---\nNEW body\n   odd spacing \n";
        let out = merged(base, base, edited);
        assert_eq!(out.content.as_deref(), Some(edited));
        assert!(out.conflicts.is_empty());
        let out = merged(base, edited, base);
        assert_eq!(out.content.as_deref(), Some(edited));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn frontmatter_added_on_one_side_merges_cleanly() {
        let base = "just body\n";
        let local = "---\ntitle: T\n---\njust body\n";
        let out = merged(base, local, base);
        assert_eq!(out.content.as_deref(), Some(local));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn frontmatter_removed_on_one_side_applies() {
        let base = "---\ntitle: T\n---\nbody\n";
        let local = "body\n";
        let out = merged(base, local, base);
        assert_eq!(out.content.as_deref(), Some(local));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn both_changed_same_frontmatter_key_identically_is_silent() {
        let base = "---\nupdated: old\n---\nbody\n";
        let changed = "---\nupdated: new\n---\nbody\n";
        let out = merged(base, changed, changed);
        assert_eq!(out.content.as_deref(), Some(changed));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn unparseable_frontmatter_falls_back_to_whole_note_keep_both() {
        let base = "---\ntitle: T\n---\nbody\n";
        let local = "---\ntitle: L\n---\nlocal body\n";
        let broken = "---\ntitle: {unclosed\n---\nremote body\n";
        let out = merged(base, local, broken);
        let content = out.content.unwrap();
        assert_eq!(out.conflicts[0].kind, ConflictKind::UnparseableFrontmatter);
        // Both full texts are preserved inside the markers, nothing parsed.
        assert!(content.contains("title: L"));
        assert!(content.contains("title: {unclosed"));
        assert!(content.contains("local body"));
        assert!(content.contains("remote body"));
        assert!(has_pending_markers(&content));
    }

    #[test]
    fn both_sides_changed_identically_body_collapses() {
        let out = merged("a\nb\n", "a\nB2\n", "a\nB2\n");
        assert_eq!(out.content.as_deref(), Some("a\nB2\n"));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn insertion_at_same_anchor_from_both_sides_keeps_both() {
        let out = merged("a\nc\n", "a\nLOCAL\nc\n", "a\nREMOTE\nc\n");
        let content = out.content.unwrap();
        assert!(content.contains(KEEP_BOTH_BEGIN));
        assert!(content.find("LOCAL").unwrap() < content.find("REMOTE").unwrap());
        assert_eq!(out.conflicts.len(), 1);
    }

    #[test]
    fn adjacent_disjoint_edits_do_not_conflict() {
        let base = "l1\nl2\nl3\nl4\nl5\n";
        let local = "L1\nl2\nl3\nl4\nl5\n";
        let remote = "l1\nl2\nl3\nl4\nR5\n";
        let out = merged(base, local, remote);
        assert_eq!(out.content.as_deref(), Some("L1\nl2\nl3\nl4\nR5\n"));
        assert!(out.conflicts.is_empty());
    }

    #[test]
    fn markers_absent_from_clean_merges() {
        let out = merged("a\nb\nc\n", "a\nL\nb\nc\n", "a\nb\nC\n");
        assert_eq!(out.content.as_deref(), Some("a\nL\nb\nC\n"));
        assert!(!has_pending_markers(out.content.as_deref().unwrap()));
    }

    #[test]
    fn diff_hunks_reproduce_the_target_exactly() {
        // Differential test against an independent reference: on small random
        // inputs, hunks must be sorted and non-overlapping, and applying them
        // to `a` must reproduce `b` exactly.
        let mut rng = Lcg::new(0x5EED);
        for _ in 0..300 {
            let n = rng.next_below(12);
            let m = rng.next_below(12);
            let a: Vec<String> = (0..n).map(|_| format!("l{}", rng.next_below(4))).collect();
            let b: Vec<String> = (0..m).map(|_| format!("l{}", rng.next_below(4))).collect();
            let aref: Vec<&str> = a.iter().map(String::as_str).collect();
            let bref: Vec<&str> = b.iter().map(String::as_str).collect();
            let hunks = diff_hunks(&aref, &bref);
            // Hunks are sorted and non-overlapping.
            for w in hunks.windows(2) {
                assert!(w[0].end() <= w[1].base_start);
            }
            // Applying the hunks to `a` reproduces `b` exactly.
            let mut applied: Vec<String> = Vec::new();
            let mut pos = 0usize;
            for h in &hunks {
                applied.extend(aref[pos..h.base_start].iter().map(|s| (*s).to_string()));
                applied.extend(h.lines.iter().cloned());
                pos = h.end();
            }
            applied.extend(aref[pos..].iter().map(|s| (*s).to_string()));
            assert_eq!(applied, b, "a={a:?} b={b:?} hunks={hunks:?}");
        }
    }

    /// Tiny deterministic RNG for the differential test; a seeded loop keeps
    /// any failure printable and reproducible.
    struct Lcg(u64);
    impl Lcg {
        fn new(seed: u64) -> Self {
            Self(seed)
        }
        fn next(&mut self) -> u64 {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            self.0
        }
        fn next_below(&mut self, bound: u64) -> usize {
            (self.next() % bound) as usize
        }
    }
}
