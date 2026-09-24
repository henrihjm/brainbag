//! Memory-health checks — the rules `AGENTS.md` states as prose, emitted as
//! structured findings. Shared by the dashboard's health panel and the future
//! `brainbag doctor` CLI.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use crate::graph::resolve_links;
use crate::note::{FrontmatterError, FrontmatterState, Note};

/// Which rule produced a finding. Order defines grouping order in output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum HealthCheck {
    /// No links in or out — the note is disconnected from the graph.
    Orphan,
    /// A wikilink matches no note (permalink, title, or path).
    BrokenLink,
    /// Two or more notes share a permalink.
    DuplicatePermalink,
    /// Frontmatter missing or unparseable.
    MissingFrontmatter,
    /// Not modified for longer than the staleness threshold.
    Stale,
    /// Body text looks like a credential.
    SecretCandidate,
}

/// How urgently a finding needs attention.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    Info,
    Warning,
    High,
}

/// One health finding, grouped by check in the panel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthFinding {
    pub check: HealthCheck,
    pub severity: Severity,
    /// Note path relative to the store root.
    pub path: PathBuf,
    pub message: String,
    /// e.g. the unresolved wikilink target, the duplicate's sibling path.
    pub detail: Option<String>,
}

/// Tunables for the checks. Defaults per the spec: staleness at 90 days.
#[derive(Debug, Clone)]
pub struct HealthOptions {
    /// Notes untouched for longer than this are flagged stale.
    pub stale_after: Duration,
}

impl Default for HealthOptions {
    fn default() -> Self {
        Self {
            stale_after: Duration::from_secs(90 * 24 * 60 * 60),
        }
    }
}

/// Run every check over the parsed notes. `now` anchors staleness (injected
/// so the checks stay pure and testable). Output is deterministic: grouped by
/// check, most severe first within a check, then by path.
pub fn run_checks(notes: &[Note], opts: &HealthOptions, now: SystemTime) -> Vec<HealthFinding> {
    let mut findings = Vec::new();
    findings.extend(orphan_findings(notes));
    findings.extend(broken_link_findings(notes));
    findings.extend(duplicate_permalink_findings(notes));
    findings.extend(frontmatter_findings(notes));
    findings.extend(stale_findings(notes, opts, now));
    findings.extend(secret_findings(notes));
    findings.sort_by(|a, b| {
        a.check
            .cmp(&b.check)
            .then(b.severity.cmp(&a.severity))
            .then(a.path.cmp(&b.path))
            .then(a.message.cmp(&b.message))
    });
    findings
}

/// A note is an orphan when nothing links to it and it links to nothing.
fn orphan_findings(notes: &[Note]) -> Vec<HealthFinding> {
    let refs = resolve_links(notes);
    // Reverse index: path -> number of resolved in-links.
    let mut in_degree: HashMap<&PathBuf, usize> = HashMap::new();
    for out in refs.values() {
        for to in &out.out_links {
            *in_degree.entry(to).or_default() += 1;
        }
    }
    notes
        .iter()
        .filter(|note| {
            let out = &refs[&note.path];
            out.out_links.is_empty() && !in_degree.contains_key(&note.path)
        })
        .map(|note| HealthFinding {
            check: HealthCheck::Orphan,
            severity: Severity::Info,
            path: note.path.clone(),
            message: "note has no links in or out".to_string(),
            detail: None,
        })
        .collect()
}

fn broken_link_findings(notes: &[Note]) -> Vec<HealthFinding> {
    let refs = resolve_links(notes);
    notes
        .iter()
        .filter_map(|note| {
            let unresolved = &refs[&note.path].unresolved;
            (!unresolved.is_empty()).then(|| HealthFinding {
                check: HealthCheck::BrokenLink,
                severity: Severity::Warning,
                path: note.path.clone(),
                message: format!(
                    "{} unresolved wikilink{}",
                    unresolved.len(),
                    if unresolved.len() == 1 { "" } else { "s" }
                ),
                detail: Some(unresolved.join(", ")),
            })
        })
        .collect()
}

fn duplicate_permalink_findings(notes: &[Note]) -> Vec<HealthFinding> {
    // Group notes by lowercase permalink; report every member of a group.
    let mut groups: HashMap<String, Vec<&Note>> = HashMap::new();
    for note in notes {
        if let Some(permalink) = &note.permalink {
            groups
                .entry(permalink.to_lowercase())
                .or_default()
                .push(note);
        }
    }
    let mut findings = Vec::new();
    for (permalink, group) in groups {
        if group.len() < 2 {
            continue;
        }
        for member in &group {
            let others: Vec<String> = group
                .iter()
                .filter(|n| n.path != member.path)
                .map(|n| n.path.to_string_lossy().to_string())
                .collect();
            findings.push(HealthFinding {
                check: HealthCheck::DuplicatePermalink,
                severity: Severity::Warning,
                path: member.path.clone(),
                message: format!("permalink {permalink:?} is used by {} notes", group.len()),
                detail: Some(others.join(", ")),
            });
        }
    }
    findings
}

fn frontmatter_findings(notes: &[Note]) -> Vec<HealthFinding> {
    notes
        .iter()
        .filter_map(|note| {
            let detail = note.frontmatter_error.as_ref()?;
            let message = match (&note.frontmatter_state, detail) {
                (FrontmatterState::Missing, _) => "note has no frontmatter block".to_string(),
                (FrontmatterState::Malformed, _) => "frontmatter is not parseable YAML".to_string(),
                (FrontmatterState::Parsed, FrontmatterError::Malformed(msg)) => {
                    format!("frontmatter field problem: {msg}")
                }
                (FrontmatterState::Parsed, FrontmatterError::Missing) => {
                    "frontmatter is missing".to_string()
                }
            };
            Some(HealthFinding {
                check: HealthCheck::MissingFrontmatter,
                severity: Severity::Warning,
                path: note.path.clone(),
                message,
                detail: None,
            })
        })
        .collect()
}

fn stale_findings(notes: &[Note], opts: &HealthOptions, now: SystemTime) -> Vec<HealthFinding> {
    notes
        .iter()
        .filter_map(|note| {
            let age = now.duration_since(note.modified).ok()?;
            (age > opts.stale_after).then(|| {
                let days = age.as_secs() / (24 * 60 * 60);
                HealthFinding {
                    check: HealthCheck::Stale,
                    severity: Severity::Info,
                    path: note.path.clone(),
                    message: format!("not modified for {days} days"),
                    detail: None,
                }
            })
        })
        .collect()
}

/// High-confidence credential shapes: any hit is worth the user's attention.
const SECRET_PATTERNS_HIGH: [&str; 7] = [
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    r"\bsk-[A-Za-z0-9]{20,}",
    r"\bsk-ant-[A-Za-z0-9\-_]{20,}",
    r"\bAKIA[0-9A-Z]{16}",
    r"\bgh[pousr]_[A-Za-z0-9]{36,}",
    r"\bgithub_pat_[A-Za-z0-9_]{22,}",
    r"\bxox[baprs]-[A-Za-z0-9\-]{10,}",
];

/// Lower-confidence shapes: assignments that look like credentials.
const SECRET_PATTERNS_WARN: [&str; 2] = [
    r#"(?i)\bapi[_-]?key\s*[:=]\s*['"]?[A-Za-z0-9\-_./+]{8,}"#,
    r#"(?i)\bpassword\s*[:=]\s*['"]?[^\s'"]{6,}"#,
];

fn secret_findings(notes: &[Note]) -> Vec<HealthFinding> {
    let mut findings = Vec::new();
    for note in notes {
        let mut reported: Vec<String> = Vec::new();
        let mut push = |severity: Severity, kind: &str, matched: &str| {
            // Never echo the full candidate back into a finding.
            let redacted: String = matched.chars().take(6).collect();
            let key = format!("{kind}:{redacted}");
            if reported.contains(&key) {
                return;
            }
            reported.push(key);
            findings.push(HealthFinding {
                check: HealthCheck::SecretCandidate,
                severity,
                path: note.path.clone(),
                message: format!("body looks like it contains a {kind}"),
                detail: Some(format!("{kind} starting {redacted}…")),
            });
        };
        for pattern in SECRET_PATTERNS_HIGH {
            if let Some(m) = regex::Regex::new(pattern)
                .ok()
                .and_then(|re| re.find(&note.body))
            {
                push(Severity::High, "secret", m.as_str());
            }
        }
        for pattern in SECRET_PATTERNS_WARN {
            if let Some(m) = regex::Regex::new(pattern)
                .ok()
                .and_then(|re| re.find(&note.body))
            {
                push(Severity::Warning, "possible credential", m.as_str());
            }
        }
    }
    findings
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::parse_note;
    use std::path::Path;
    use std::time::UNIX_EPOCH;

    const NOW: SystemTime = UNIX_EPOCH;

    fn note(path: &str, raw: &str) -> Note {
        parse_note(PathBuf::from(path), raw, NOW)
    }

    fn opts() -> HealthOptions {
        HealthOptions::default()
    }

    #[test]
    fn isolated_note_is_orphan() {
        let notes = vec![
            note("coffee.md", "---\ntitle: Coffee\n---\n\nPour over.\n"),
            note(
                "tea.md",
                "---\ntitle: Tea\n---\n\n- relates_to [[Coffee]]\n",
            ),
            note("island.md", "---\ntitle: Island\n---\n\nNo links at all.\n"),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        let orphans: Vec<&HealthFinding> = findings
            .iter()
            .filter(|f| f.check == HealthCheck::Orphan)
            .collect();
        assert_eq!(orphans.len(), 1);
        assert_eq!(orphans[0].path, PathBuf::from("island.md"));
        assert_eq!(orphans[0].severity, Severity::Info);
        // Coffee and Tea link to each other — neither is an orphan.
        assert!(!findings
            .iter()
            .any(|f| f.check == HealthCheck::Orphan && f.path == Path::new("coffee.md")));
    }

    #[test]
    fn unresolved_wikilink_is_reported_with_target_detail() {
        let notes = vec![note(
            "tea.md",
            "---\ntitle: Tea\n---\n\n- relates_to [[Missing Note]]\n",
        )];
        let findings = run_checks(&notes, &opts(), NOW);
        let broken: Vec<&HealthFinding> = findings
            .iter()
            .filter(|f| f.check == HealthCheck::BrokenLink)
            .collect();
        assert_eq!(broken.len(), 1);
        assert_eq!(broken[0].detail.as_deref(), Some("Missing Note"));
        assert_eq!(broken[0].severity, Severity::Warning);
    }

    #[test]
    fn duplicate_permalinks_flag_every_member() {
        let notes = vec![
            note("a.md", "---\ntitle: A\npermalink: same\n---\n\na\n"),
            note("b.md", "---\ntitle: B\npermalink: Same\n---\n\nb\n"),
            note("c.md", "---\ntitle: C\npermalink: distinct\n---\n\nc\n"),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        let dupes: Vec<&HealthFinding> = findings
            .iter()
            .filter(|f| f.check == HealthCheck::DuplicatePermalink)
            .collect();
        assert_eq!(dupes.len(), 2);
        assert_eq!(dupes[0].path, PathBuf::from("a.md"));
        assert_eq!(dupes[0].detail.as_deref(), Some("b.md"));
        assert_eq!(dupes[1].path, PathBuf::from("b.md"));
        assert_eq!(dupes[1].detail.as_deref(), Some("a.md"));
    }

    #[test]
    fn missing_and_malformed_frontmatter_are_flagged() {
        let notes = vec![
            note("plain.md", "No frontmatter here.\n"),
            note("broken.md", "---\ntitle: [unclosed\n---\n\nbody\n"),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        let fm: Vec<&HealthFinding> = findings
            .iter()
            .filter(|f| f.check == HealthCheck::MissingFrontmatter)
            .collect();
        assert_eq!(fm.len(), 2);
        assert_eq!(fm[0].path, PathBuf::from("broken.md"));
        assert_eq!(fm[0].message, "frontmatter is not parseable YAML");
        assert_eq!(fm[1].path, PathBuf::from("plain.md"));
        assert_eq!(fm[1].message, "note has no frontmatter block");
    }

    #[test]
    fn staleness_uses_configurable_threshold() {
        // Anchor the clock in the past so a note "written" 200 days earlier
        // has a real age.
        let now = UNIX_EPOCH + Duration::from_secs(1_000 * 24 * 60 * 60);
        let then = now - Duration::from_secs(200 * 24 * 60 * 60);
        let stale_note = parse_note(
            PathBuf::from("old.md"),
            "---\ntitle: Old\n---\n\nbody\n",
            then,
        );
        let fresh = parse_note(
            PathBuf::from("fresh.md"),
            "---\ntitle: Fresh\n---\n\nbody\n",
            now,
        );

        // Default threshold (90 days): the 200-day-old note is stale.
        let findings = run_checks(std::slice::from_ref(&stale_note), &opts(), now);
        assert!(findings
            .iter()
            .any(|f| f.check == HealthCheck::Stale && f.path == Path::new("old.md")));

        // Same note, threshold beyond its age → not stale.
        let generous = HealthOptions {
            stale_after: Duration::from_secs(100_000 * 24 * 60 * 60),
        };
        let findings = run_checks(std::slice::from_ref(&stale_note), &generous, now);
        assert!(!findings.iter().any(|f| f.check == HealthCheck::Stale));

        // Fresh note (modified at `now`) is never stale.
        let findings = run_checks(std::slice::from_ref(&fresh), &opts(), now);
        assert!(!findings.iter().any(|f| f.check == HealthCheck::Stale));
    }

    #[test]
    fn secret_candidates_are_detected_with_severity() {
        let notes = vec![
            note(
                "keys.md",
                "---\ntitle: Keys\n---\n\nUse sk-abcdefghij0123456789 or AKIAIOSFODNN7EXAMPLE.\n",
            ),
            note(
                "creds.md",
                "---\ntitle: Creds\n---\n\npassword: hunter22 here\n",
            ),
            note(
                "clean.md",
                "---\ntitle: Clean\n---\n\nJust an ordinary note about keys and doors.\n",
            ),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        let secrets: Vec<&HealthFinding> = findings
            .iter()
            .filter(|f| f.check == HealthCheck::SecretCandidate)
            .collect();
        // Two distinct hits on keys.md (high), one on creds.md (warning).
        assert_eq!(secrets.len(), 3);
        assert_eq!(secrets[0].path, PathBuf::from("keys.md"));
        assert_eq!(secrets[0].severity, Severity::High);
        // Candidates are redacted in findings.
        assert!(secrets[0].detail.as_deref().unwrap_or("").ends_with('…'));
        assert!(!secrets[0]
            .detail
            .as_deref()
            .unwrap_or("")
            .contains("abcdefghij"));
        assert_eq!(secrets[2].path, PathBuf::from("creds.md"));
        assert_eq!(secrets[2].severity, Severity::Warning);
        // Clean note: no secret findings.
        assert!(!secrets.iter().any(|f| f.path == Path::new("clean.md")));
    }

    #[test]
    fn findings_are_grouped_and_severity_ordered() {
        let notes = vec![
            note("z.md", "no frontmatter\n\n[[Nobody]]\n"),
            note("a.md", "---\ntitle: A\npermalink: dup\n---\n\n[[Nobody]]\n"),
            note(
                "b.md",
                "---\ntitle: B\npermalink: dup\n---\n\npassword: hunter22\n",
            ),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        // Grouped by check (enum order), most severe first within a check.
        for pair in findings.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            assert!(a.check <= b.check, "check grouping regressed: {findings:?}");
            if a.check == b.check {
                assert!(a.severity >= b.severity, "severity regressed: {findings:?}");
                assert!(a.path <= b.path, "path order regressed: {findings:?}");
            }
        }
        // Enum order defines grouping: orphans first, secrets last.
        assert_eq!(findings.first().unwrap().check, HealthCheck::Orphan);
        assert_eq!(findings.last().unwrap().check, HealthCheck::SecretCandidate);
    }

    #[test]
    fn well_linked_store_has_no_findings() {
        let notes = vec![
            note(
                "a.md",
                "---\ntitle: A\npermalink: a\n---\n\n- relates_to [[B]]\n",
            ),
            note(
                "b.md",
                "---\ntitle: B\npermalink: b\n---\n\nBack to [[A]].\n",
            ),
        ];
        let findings = run_checks(&notes, &opts(), NOW);
        assert!(findings.is_empty(), "unexpected findings: {findings:?}");
    }
}
