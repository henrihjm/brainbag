//! Core data model: parsed notes, frontmatter, observations, and relations.
//!
//! Plain vocabulary shared by every later stage: the parser fills it from
//! Markdown; section mapping, ranking, and packing consume it. No store I/O
//! lives here.
//!
//! Link resolution keys ([`normalize_key`]) fold case, whitespace, and
//! `_`/`-` so `[[Auth_Flow]]`, `[[auth flow]]`, and a permalink
//! `auth-flow` all collide — the spec's case-insensitive, underscore/hyphen
//! fallback. Dangling links are ordinary values, never errors.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::Serialize;

/// A parsed note, ready for section mapping.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Note {
    /// Path relative to the store root.
    pub path: PathBuf,
    /// Frontmatter fields; all defaults when the note has no block.
    pub frontmatter: Frontmatter,
    /// Display title: frontmatter `title`, else the file stem.
    pub title: String,
    /// Stable identifier: frontmatter `permalink`, else kebab-case of the
    /// title (which itself falls back to the file stem).
    pub permalink: String,
    /// Normalized [`Self::permalink`] for link resolution.
    pub permalink_key: String,
    /// Observations in document order.
    pub observations: Vec<Observation>,
    /// Relations (`- type [[Target]]` lines) in document order.
    pub relations: Vec<Relation>,
    /// Bare `[[wikilinks]]` outside relation lines, in document order.
    pub wikilinks: Vec<Wikilink>,
    /// Body text without the frontmatter block (line endings normalized to `\n`).
    pub body: String,
    /// Tolerated field-level issues (e.g. unparsable dates). Never fatal.
    pub warnings: Vec<String>,
}

/// Frontmatter fields the engine reads by name; anything else is preserved.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Frontmatter {
    pub title: Option<String>,
    /// The note's `type` field — free-form (`person`, `project`, `note`, …).
    pub note_type: Option<String>,
    pub tags: Vec<String>,
    pub permalink: Option<String>,
    /// Authoritative recency source when present (overrides fs mtime).
    pub created: Option<Timestamp>,
    /// Authoritative recency source when present (overrides fs mtime).
    pub modified: Option<Timestamp>,
    /// Every other field, preserved rather than dropped.
    pub extras: BTreeMap<String, ExtraValue>,
}

/// An extra frontmatter field, preserved instead of dropped.
///
/// `raw` holds the value text: the unquoted scalar as written, or list
/// items joined with `, ` (both flow `[a, b]` and block `- item` forms).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ExtraValue {
    pub raw: String,
}

/// An observation line: `- [category] text #tag (context)`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Observation {
    pub category: String,
    /// Observation text with inline `#tags` and the trailing `(context)`
    /// removed.
    pub text: String,
    /// Inline `#tags` in document order, `#` stripped.
    pub tags: Vec<String>,
    /// Trailing `(context)` when present, parentheses stripped.
    pub context: Option<String>,
}

/// A relation line: `- relates_to [[Target]]`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Relation {
    pub relation_type: String,
    /// Target as written inside `[[ ]]` (before any `|` display alias).
    pub target: String,
    /// Normalized [`Self::target`] for link resolution.
    pub target_key: String,
}

/// A bare `[[wikilink]]` in the body, not on a relation line.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Wikilink {
    /// Target as written inside `[[ ]]` (before any `|` display alias).
    pub target: String,
    /// Normalized [`Self::target`] for link resolution.
    pub target_key: String,
}

/// A frontmatter timestamp, parsed from RFC 3339-ish text without pulling
/// in a date crate: `YYYY-MM-DD`, optional `HH:MM[:SS[.frac]]`, optional
/// `Z` or `±HH[:MM]` offset. Date-only means midnight UTC. Ordering is by
/// instant (offset applied); the raw text is kept for diagnostics.
#[derive(Debug, Clone, Serialize)]
pub struct Timestamp {
    epoch_seconds: i64,
    raw: String,
}

impl Timestamp {
    /// Parses a timestamp, tolerating surrounding quotes and a space
    /// instead of `T` between date and time. Returns `None` on anything it
    /// cannot read — callers treat that as a field-level warning, not a
    /// note failure.
    pub fn parse(raw: &str) -> Option<Timestamp> {
        let text = raw.trim();
        let text = unquote(text).trim();
        if text.is_empty() {
            return None;
        }
        // Split the date off; the separator is `T` or a single space.
        let (date_part, rest) = match text.find(['T', ' ']) {
            Some(idx) => (&text[..idx], Some(text[idx + 1..].trim())),
            None => (text, None),
        };
        let (year, month, day) = parse_date(date_part)?;

        // Optional time and offset.
        let (time_part, offset_part) = match rest {
            None => (None, None),
            Some(rest) => match rest.rfind(['Z', 'z', '+', '-']) {
                Some(idx) if idx > 0 => (
                    Some(rest[..idx].trim()),
                    Some(offset_seconds(&rest[idx..])?),
                ),
                // A `-`/`+` at position 0 cannot start an offset here.
                Some(_) => return None,
                None => (Some(rest), Some(0)),
            },
        };
        let offset = offset_part.unwrap_or(0);

        let (hour, minute, second) = match time_part {
            None => (0, 0, 0),
            Some(time) => parse_time(time)?,
        };
        let epoch_seconds = days_from_civil(year, month, day) * 86_400
            + hour as i64 * 3_600
            + minute as i64 * 60
            + second as i64
            - offset;
        Some(Timestamp {
            epoch_seconds,
            raw: raw.trim().to_string(),
        })
    }

    pub fn epoch_seconds(&self) -> i64 {
        self.epoch_seconds
    }

    pub fn raw(&self) -> &str {
        &self.raw
    }
}

impl PartialEq for Timestamp {
    fn eq(&self, other: &Self) -> bool {
        self.epoch_seconds == other.epoch_seconds
    }
}
impl Eq for Timestamp {}

impl PartialOrd for Timestamp {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Timestamp {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.epoch_seconds.cmp(&other.epoch_seconds)
    }
}

/// `YYYY-MM-DD` with range checks.
fn parse_date(s: &str) -> Option<(i64, u32, u32)> {
    let mut parts = s.split('-');
    let year: i64 = parts.next()?.parse().ok()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some((year, month, day))
}

/// `HH:MM[:SS[.frac]]` — fractional seconds parse but carry no sub-second
/// precision at second granularity.
fn parse_time(s: &str) -> Option<(u32, u32, u32)> {
    let secs_part = s.split('.').next()?;
    let mut parts = secs_part.split(':');
    let hour: u32 = parts.next()?.parse().ok()?;
    let minute: u32 = parts.next()?.parse().ok()?;
    let second: u32 = match parts.next() {
        Some(sec) => sec.parse().ok()?,
        None => 0,
    };
    if parts.next().is_some() || hour >= 24 || minute >= 60 || second >= 60 {
        return None;
    }
    Some((hour, minute, second))
}

/// `Z`, `±HH`, `±HH:MM`, or `±HHMM` → offset seconds east of UTC.
fn offset_seconds(s: &str) -> Option<i64> {
    if s.eq_ignore_ascii_case("z") {
        return Some(0);
    }
    let (sign, digits) = match s.strip_prefix('+') {
        Some(rest) => (1, rest),
        None => (-1, s.strip_prefix('-')?),
    };
    let digits = digits.replace(':', "");
    if digits.is_empty() || digits.len() > 4 {
        return None;
    }
    let (hours, minutes) = match digits.len() {
        1 | 2 => (digits.parse::<i64>().ok()?, 0),
        3 | 4 => {
            let split = digits.len() - 2;
            (digits[..split].parse().ok()?, digits[split..].parse().ok()?)
        }
        _ => return None,
    };
    if minutes >= 60 {
        return None;
    }
    Some(sign * (hours * 3_600 + minutes * 60))
}

/// Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm).
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = y - era * 400; // [0, 399]
    let mp = i64::from((month + 9) % 12); // March = 0
    let doy = (153 * mp + 2) / 5 + i64::from(day) - 1; // [0, 365]
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Strips one matching pair of single or double quotes, if present.
pub(crate) fn unquote(text: &str) -> &str {
    let bytes = text.as_bytes();
    if bytes.len() >= 2 {
        let first = bytes[0];
        let last = bytes[bytes.len() - 1];
        if (first == b'"' || first == b'\'') && first == last {
            return &text[1..text.len() - 1];
        }
    }
    text
}

/// Normalizes an identifier for link resolution: lowercased, whitespace and
/// `_` folded to `-`, runs collapsed, edges trimmed.
pub fn normalize_key(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut prev_dash = true; // trims leading dashes too
    for ch in text.to_lowercase().chars() {
        let mapped = if ch.is_whitespace() || ch == '_' {
            '-'
        } else {
            ch
        };
        if mapped == '-' {
            if prev_dash {
                continue;
            }
            prev_dash = true;
        } else {
            prev_dash = false;
        }
        out.push(mapped);
    }
    if out.ends_with('-') {
        out.pop();
    }
    out
}

/// Kebab-cases free text for permalink fallbacks: non-alphanumeric runs
/// become single `-`, lowercased, edges trimmed.
pub fn kebab_case(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut prev_dash = true;
    for ch in text.chars() {
        if ch.is_alphanumeric() {
            for lower in ch.to_lowercase() {
                out.push(lower);
            }
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_key_folds_case_underscore_and_space() {
        assert_eq!(normalize_key("Auth_Flow"), "auth-flow");
        assert_eq!(normalize_key("AUTH FLOW"), "auth-flow");
        assert_eq!(
            normalize_key("Portable Knowledge Layer"),
            "portable-knowledge-layer"
        );
        assert_eq!(normalize_key("--weird--title__"), "weird-title");
        assert_eq!(normalize_key("  "), "");
    }

    #[test]
    fn kebab_case_lowercases_and_dashes_punctuation() {
        assert_eq!(kebab_case("Auth Flow Decisions"), "auth-flow-decisions");
        assert_eq!(kebab_case("  Multiple   Spaces!! "), "multiple-spaces");
        assert_eq!(
            kebab_case("Portable Knowledge Layer"),
            "portable-knowledge-layer"
        );
        assert_eq!(kebab_case("Über_Cool"), "über-cool");
        assert_eq!(kebab_case("!!!"), "");
    }

    #[test]
    fn timestamp_parses_date_only_as_midnight_utc() {
        let ts = Timestamp::parse("2026-09-24").expect("date-only parses");
        assert_eq!(ts.epoch_seconds(), 1_790_208_000);
        assert_eq!(ts.raw(), "2026-09-24");
    }

    #[test]
    fn timestamp_parses_rfc3339_utc() {
        let ts = Timestamp::parse("2026-09-24T20:50:00Z").expect("rfc3339 parses");
        assert_eq!(ts.epoch_seconds(), 1_790_208_000 + 20 * 3_600 + 50 * 60);
    }

    #[test]
    fn timestamp_parses_fraction_and_offset() {
        // +02:00 means the instant is two hours earlier than the wall clock.
        let ts = Timestamp::parse("2026-09-24T20:50:00.123456+02:00").expect("parses");
        assert_eq!(ts.epoch_seconds(), 1_790_208_000 + 18 * 3_600 + 50 * 60);
        // Same instant written with a `-04:30` offset and no colons.
        let neg = Timestamp::parse("2026-09-24T16:20:00-0430").expect("parses");
        assert_eq!(
            neg.epoch_seconds(),
            1_790_208_000 + 16 * 3_600 + 20 * 60 + 4 * 3_600 + 30 * 60
        );
    }

    #[test]
    fn timestamp_tolerates_quotes_and_space_separator() {
        let quoted = Timestamp::parse("'2026-09-24 20:50:00'").expect("parses");
        let plain = Timestamp::parse("2026-09-24T20:50:00").expect("parses");
        assert_eq!(quoted, plain);
    }

    #[test]
    fn timestamp_orders_by_instant_not_text() {
        // Textually later (09-25) but instant-earlier: 01:00+02:00 == 23:00Z
        // on 09-24, which precedes 23:30Z.
        let earlier_instant = Timestamp::parse("2026-09-25T01:00:00+02:00").unwrap();
        let later_instant = Timestamp::parse("2026-09-24T23:30:00Z").unwrap();
        assert!(earlier_instant < later_instant);
    }

    #[test]
    fn timestamp_rejects_garbage() {
        for bad in [
            "",
            "not a date",
            "2026-13-01",
            "2026-09-32",
            "2026-09-24T25:00:00",
            "2026-09-24T10:61:00",
            "2026-09-24T10:00:61",
            "2026-9-24T10:00+99:99",
        ] {
            assert!(Timestamp::parse(bad).is_none(), "should reject {bad:?}");
        }
    }
}
