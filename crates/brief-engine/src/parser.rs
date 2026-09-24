//! Markdown + frontmatter parsing into the model; malformed notes are
//! skipped, never fatal.
//!
//! Tolerances, per the spec:
//! - No frontmatter block → a valid note with fallback title/permalink.
//! - Malformed frontmatter (unterminated block, unparsable line) →
//!   [`NoteParse::Skipped`]; the caller counts it and keeps loading the
//!   store. A parse failure is contained to one note by construction.
//! - Field-level damage (unparsable date, duplicate key, list where a
//!   scalar belongs) → a warning on the parsed note, which survives.
//!
//! The frontmatter reader is a deliberate YAML subset: `key: value`
//! scalars, flow `[a, b]` and block `- item` lists, quoted strings,
//! `|`/`>` block scalars, comments, and indented raw blocks preserved
//! as-is for extras. Anything the engine doesn't need (anchors, aliases,
//! multi-document) shows up as malformed and skips just that note.
//!
//! Body recognition follows the basic-memory format: `- [category] text
//! #tag (context)` observations, `- type [[Target]]` relations, and bare
//! `[[wikilinks]]` anywhere else. Checkbox tasks (`- [ ]`, `- [x]`) are
//! not observations. Dangling links parse to ordinary values.

use std::ffi::OsStr;
use std::path::Path;

use crate::model::{
    kebab_case, normalize_key, unquote, ExtraValue, Frontmatter, Note, Observation, Relation,
    Timestamp, Wikilink,
};

/// The outcome of parsing one note's content.
#[derive(Debug, Clone, PartialEq)]
pub enum NoteParse {
    /// The note parsed; field-level issues ride along in `Note::warnings`.
    Parsed(Box<Note>),
    /// The note could not be parsed; the caller counts the reason and
    /// moves on. Never store-level.
    Skipped(SkipReason),
}

/// Why a single note was dropped from the index.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SkipReason {
    /// The frontmatter block is unterminated or contains an unparsable line.
    MalformedFrontmatter(String),
}

/// Parses one note: `rel_path` is relative to the store root, `content`
/// the file's text. Total — a note that fails to parse is skipped and
/// counted, never fatal to a store load.
pub fn parse_note(rel_path: &Path, content: &str) -> NoteParse {
    let content = content.strip_prefix('\u{feff}').unwrap_or(content);
    let lines: Vec<&str> = content.lines().collect();

    if !lines.first().is_some_and(|first| first.trim_end() == "---") {
        // No frontmatter: the whole text is body, with fallback identity.
        let (observations, relations, wikilinks) = parse_body(content);
        return NoteParse::Parsed(Box::new(build_note(
            rel_path,
            Frontmatter::default(),
            Vec::new(),
            content.to_string(),
            observations,
            relations,
            wikilinks,
        )));
    }

    let terminator = lines
        .iter()
        .enumerate()
        .skip(1)
        .find(|(_, line)| {
            let trimmed = line.trim_end();
            trimmed == "---" || trimmed == "..."
        })
        .map(|(idx, _)| idx);
    let Some(term) = terminator else {
        return NoteParse::Skipped(SkipReason::MalformedFrontmatter(
            "unterminated frontmatter block".to_string(),
        ));
    };

    let frontmatter_text = lines[1..term].join("\n");
    match parse_frontmatter(&frontmatter_text) {
        Err(detail) => NoteParse::Skipped(SkipReason::MalformedFrontmatter(detail)),
        Ok((frontmatter, warnings)) => {
            let body = lines[term + 1..].join("\n");
            let (observations, relations, wikilinks) = parse_body(&body);
            NoteParse::Parsed(Box::new(build_note(
                rel_path,
                frontmatter,
                warnings,
                body,
                observations,
                relations,
                wikilinks,
            )))
        }
    }
}

/// Assembles the [`Note`]: resolved title, permalink fallbacks
/// (frontmatter → kebab(title) → kebab(file stem)), and resolution keys.
fn build_note(
    rel_path: &Path,
    frontmatter: Frontmatter,
    warnings: Vec<String>,
    body: String,
    observations: Vec<Observation>,
    relations: Vec<Relation>,
    wikilinks: Vec<Wikilink>,
) -> Note {
    let stem = rel_path
        .file_stem()
        .and_then(OsStr::to_str)
        .unwrap_or("untitled");
    let title = frontmatter
        .title
        .clone()
        .unwrap_or_else(|| stem.to_string());
    let permalink = frontmatter
        .permalink
        .clone()
        .unwrap_or_else(|| kebab_case(&title));
    let permalink_key = normalize_key(&permalink);
    Note {
        path: rel_path.to_path_buf(),
        frontmatter,
        title,
        permalink,
        permalink_key,
        observations,
        relations,
        wikilinks,
        body,
        warnings,
    }
}

/// A frontmatter value as read: scalar text or list items.
#[derive(Debug, Clone, PartialEq)]
enum FieldValue {
    Scalar(String),
    List(Vec<String>),
}

impl FieldValue {
    fn raw_text(self) -> String {
        match self {
            FieldValue::Scalar(s) => s,
            FieldValue::List(items) => items.join(", "),
        }
    }
}

/// Parses the frontmatter body (between the `---` fences) into fields and
/// warnings. `Err` carries the skip detail for malformed frontmatter.
fn parse_frontmatter(text: &str) -> Result<(Frontmatter, Vec<String>), String> {
    let lines: Vec<&str> = text.lines().collect();
    let mut frontmatter = Frontmatter::default();
    let mut warnings = Vec::new();
    let mut i = 0;

    while i < lines.len() {
        let trimmed = lines[i].trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            i += 1;
            continue;
        }
        if trimmed.starts_with("- ") {
            return Err(format!("list item before any key (line {})", i + 1));
        }
        let (key, inline) =
            split_kv(trimmed).ok_or_else(|| format!("unparsable frontmatter line {}", i + 1))?;
        i += 1;

        match inline {
            Some(value) if is_block_indicator(&value) => {
                let (raw, next) = match collect_indented_block(&lines, i) {
                    Some(block) => block,
                    None => (String::new(), i),
                };
                i = next;
                apply_field(
                    key,
                    FieldValue::Scalar(raw),
                    &mut frontmatter,
                    &mut warnings,
                );
            }
            Some(value) => {
                apply_field(key, process_value(&value), &mut frontmatter, &mut warnings);
            }
            None => {
                if let Some((items, next)) = collect_list_items(&lines, i) {
                    i = next;
                    apply_field(
                        key,
                        FieldValue::List(items),
                        &mut frontmatter,
                        &mut warnings,
                    );
                } else if let Some((raw, next)) = collect_indented_block(&lines, i) {
                    i = next;
                    frontmatter.extras.insert(key, ExtraValue { raw });
                } else {
                    // Key with no value (`tags:` alone) — present but empty.
                    apply_field(
                        key,
                        FieldValue::Scalar(String::new()),
                        &mut frontmatter,
                        &mut warnings,
                    );
                }
            }
        }
    }
    Ok((frontmatter, warnings))
}

/// Routes a parsed field to the named frontmatter slots; everything else
/// is preserved in `extras`.
fn apply_field(
    key: String,
    value: FieldValue,
    frontmatter: &mut Frontmatter,
    warnings: &mut Vec<String>,
) {
    match key.as_str() {
        "title" => set_scalar(&mut frontmatter.title, &key, value, warnings),
        "type" => set_scalar(&mut frontmatter.note_type, &key, value, warnings),
        "permalink" => set_scalar(&mut frontmatter.permalink, &key, value, warnings),
        "tags" => frontmatter.tags = value_to_tags(value),
        "created" => set_timestamp(&mut frontmatter.created, &key, value, warnings),
        "modified" => set_timestamp(&mut frontmatter.modified, &key, value, warnings),
        _ => {
            let raw = value.raw_text();
            frontmatter.extras.insert(key, ExtraValue { raw });
        }
    }
}

fn set_scalar(slot: &mut Option<String>, key: &str, value: FieldValue, warnings: &mut Vec<String>) {
    match value {
        FieldValue::Scalar(text) => {
            if slot.is_some() {
                warnings.push(format!(
                    "duplicate frontmatter key {key:?}; keeping the last value"
                ));
            }
            let trimmed = text.trim().to_string();
            *slot = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        FieldValue::List(_) => {
            warnings.push(format!(
                "frontmatter key {key:?} expects a scalar; ignoring list value"
            ));
        }
    }
}

fn set_timestamp(
    slot: &mut Option<Timestamp>,
    key: &str,
    value: FieldValue,
    warnings: &mut Vec<String>,
) {
    match value {
        FieldValue::Scalar(text) => match Timestamp::parse(&text) {
            Some(ts) => {
                if slot.is_some() {
                    warnings.push(format!(
                        "duplicate frontmatter key {key:?}; keeping the last value"
                    ));
                }
                *slot = Some(ts);
            }
            None => warnings.push(format!("unparsable {key} timestamp {text:?}; ignoring")),
        },
        FieldValue::List(_) => {
            warnings.push(format!(
                "frontmatter key {key:?} expects a scalar; ignoring list value"
            ));
        }
    }
}

fn value_to_tags(value: FieldValue) -> Vec<String> {
    match value {
        FieldValue::Scalar(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                Vec::new()
            } else {
                vec![trimmed.to_string()]
            }
        }
        FieldValue::List(items) => items.into_iter().filter(|tag| !tag.is_empty()).collect(),
    }
}

/// Splits `key: value` at the first colon. A missing value means the key
/// may own a following block list or indented block.
fn split_kv(line: &str) -> Option<(String, Option<String>)> {
    let idx = line.find(':')?;
    let key = line[..idx].trim();
    if key.is_empty() {
        return None;
    }
    let rest = line[idx + 1..].trim();
    let value = if rest.is_empty() {
        None
    } else {
        Some(rest.to_string())
    };
    Some((unquote(key).trim().to_string(), value))
}

/// Classifies an inline value as flow list or scalar, stripping comments
/// and quotes.
fn process_value(inline: &str) -> FieldValue {
    let stripped = strip_inline_comment(inline);
    let trimmed = stripped.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('[') && trimmed.ends_with(']') {
        return FieldValue::List(parse_flow_list(&trimmed[1..trimmed.len() - 1]));
    }
    FieldValue::Scalar(unquote(trimmed).trim().to_string())
}

/// Per-item scalar cleanup for list values.
fn process_list_item(item: &str) -> String {
    let stripped = strip_inline_comment(item);
    unquote(stripped.trim()).trim().to_string()
}

/// Removes a trailing `# comment` that is outside quotes and preceded by
/// whitespace.
fn strip_inline_comment(value: &str) -> &str {
    let bytes = value.as_bytes();
    let mut in_quote: Option<u8> = None;
    for (idx, &byte) in bytes.iter().enumerate() {
        match in_quote {
            Some(quote) => {
                if byte == quote {
                    in_quote = None;
                }
            }
            None => {
                if byte == b'"' || byte == b'\'' {
                    in_quote = Some(byte);
                } else if byte == b'#'
                    && (idx == 0 || bytes[idx - 1] == b' ' || bytes[idx - 1] == b'\t')
                {
                    return value[..idx].trim_end();
                }
            }
        }
    }
    value
}

/// Splits flow-list content on commas outside quotes; items are unquoted
/// and empties dropped.
fn parse_flow_list(inner: &str) -> Vec<String> {
    let mut items = Vec::new();
    let mut current = String::new();
    let mut in_quote: Option<char> = None;
    for ch in inner.chars() {
        match in_quote {
            Some(quote) => {
                current.push(ch);
                if ch == quote {
                    in_quote = None;
                }
            }
            None => {
                if ch == '"' || ch == '\'' {
                    in_quote = Some(ch);
                    current.push(ch);
                } else if ch == ',' {
                    items.push(current.clone());
                    current.clear();
                } else {
                    current.push(ch);
                }
            }
        }
    }
    items.push(current);
    items
        .iter()
        .map(|item| unquote(item.trim()).trim().to_string())
        .filter(|item| !item.is_empty())
        .collect()
}

/// `|`, `>` with optional chomping/indent digits — a block scalar opener.
fn is_block_indicator(value: &str) -> bool {
    let mut chars = value.chars();
    match chars.next() {
        Some('|' | '>') => chars.all(|c| c == '-' || c == '+' || c.is_ascii_digit()),
        _ => false,
    }
}

/// Collects `- item` lines (skipping blanks and comments) starting at
/// `start`. Returns items and the resume index, or `None` if the first
/// content line is not a list item.
fn collect_list_items(lines: &[&str], start: usize) -> Option<(Vec<String>, usize)> {
    let mut items = Vec::new();
    let mut i = start;
    while i < lines.len() {
        let trimmed = lines[i].trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            i += 1;
            continue;
        }
        let Some(item) = trimmed.strip_prefix("- ") else {
            break;
        };
        items.push(process_list_item(item));
        i += 1;
    }
    if items.is_empty() {
        None
    } else {
        Some((items, i))
    }
}

/// Collects an indented block after `key:` (a nested map or block scalar
/// body) verbatim. Returns the raw text and the resume index, or `None`
/// if no indented content follows.
fn collect_indented_block(lines: &[&str], start: usize) -> Option<(String, usize)> {
    let mut collected: Vec<&str> = Vec::new();
    let mut i = start;
    while i < lines.len() {
        let line = lines[i];
        if line.trim().is_empty() {
            collected.push("");
            i += 1;
        } else if line.starts_with([' ', '\t']) {
            collected.push(line);
            i += 1;
        } else {
            break;
        }
    }
    while collected.first().is_some_and(|line| line.is_empty()) {
        collected.remove(0);
    }
    while collected.last().is_some_and(|line| line.is_empty()) {
        collected.pop();
    }
    if collected.is_empty() {
        None
    } else {
        Some((collected.join("\n"), i))
    }
}

/// Walks body lines: list items become observations, relations, or bare
/// links; other lines contribute bare wikilinks.
fn parse_body(body: &str) -> (Vec<Observation>, Vec<Relation>, Vec<Wikilink>) {
    let mut observations = Vec::new();
    let mut relations = Vec::new();
    let mut wikilinks = Vec::new();
    for line in body.lines() {
        let trimmed = line.trim_start();
        let Some(item) = trimmed.strip_prefix("- ") else {
            wikilinks.extend(scan_wikilinks(trimmed));
            continue;
        };
        if let Some(observation) = parse_observation(item) {
            observations.push(observation);
            // Links inside observation text still count as bare wikilinks.
            wikilinks.extend(scan_wikilinks(item));
        } else if let Some(relation) = parse_relation(item) {
            // The relation owns its target; do not also count it as bare.
            relations.push(relation);
        } else {
            wikilinks.extend(scan_wikilinks(item));
        }
    }
    (observations, relations, wikilinks)
}

/// Parses `- [category] text #tag (context)`. Checkbox task markers
/// (`- [ ]`, `- [x]`) return `None`, as do degenerate `[category]` lines
/// with no text, tags, or context.
fn parse_observation(item: &str) -> Option<Observation> {
    let inner = item.strip_prefix('[')?;
    let close = inner.find(']')?;
    let category = inner[..close].trim();
    if category.is_empty()
        || category.eq_ignore_ascii_case("x")
        || category == "-"
        || category == ">"
    {
        return None;
    }
    let after = inner[close + 1..].trim_start();
    let (without_context, context) = split_context(after);
    let (text, tags) = extract_tags(without_context);
    if text.is_empty() && tags.is_empty() && context.is_none() {
        return None;
    }
    Some(Observation {
        category: category.to_string(),
        text,
        tags,
        context,
    })
}

/// Splits a trailing `(context)` off the observation text. A `()` or
/// unmatched `(` stays part of the text.
fn split_context(text: &str) -> (&str, Option<String>) {
    let trimmed = text.trim_end();
    if trimmed.ends_with(')') {
        if let Some(open) = trimmed.rfind('(') {
            let ctx = trimmed[open + 1..trimmed.len() - 1].trim();
            if !ctx.is_empty() {
                return (trimmed[..open].trim_end(), Some(ctx.to_string()));
            }
        }
    }
    (trimmed, None)
}

/// Removes `#tags` from the text (boundary-required `#`), returning the
/// cleaned text and tags in document order.
fn extract_tags(text: &str) -> (String, Vec<String>) {
    let mut tags = Vec::new();
    let mut cleaned = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let at_boundary = i == 0 || chars[i - 1].is_whitespace();
        if chars[i] == '#' && at_boundary {
            let mut j = i + 1;
            let mut tag = String::new();
            while j < chars.len()
                && (chars[j].is_alphanumeric()
                    || chars[j] == '-'
                    || chars[j] == '_'
                    || chars[j] == '/')
            {
                tag.push(chars[j]);
                j += 1;
            }
            if !tag.is_empty() {
                tags.push(tag);
                i = j;
                continue;
            }
        }
        cleaned.push(chars[i]);
        i += 1;
    }
    let text = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    (text, tags)
}

/// Parses `- relates_to [[Target]]` — a list item that is exactly a
/// relation type followed by one wikilink. Anything extra on the line
/// (prose, a second link) falls back to bare-wikilink scanning.
fn parse_relation(item: &str) -> Option<Relation> {
    let space = item.find(char::is_whitespace)?;
    let relation_type = &item[..space];
    if relation_type.is_empty()
        || !relation_type
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return None;
    }
    let target_part = item[space..].trim();
    let inner = target_part.strip_prefix("[[")?.strip_suffix("]]")?;
    if inner.contains('[') || inner.contains(']') {
        return None;
    }
    let (target, _) = split_display(inner.trim());
    if target.is_empty() {
        return None;
    }
    Some(Relation {
        relation_type: relation_type.to_string(),
        target: target.to_string(),
        target_key: normalize_key(target),
    })
}

/// Finds every `[[wikilink]]` occurrence on a line, in order. `[[target |
/// display]]` yields the target; malformed or empty links are skipped
/// silently. Unclosed `[[` ends the scan.
fn scan_wikilinks(line: &str) -> Vec<Wikilink> {
    let mut out = Vec::new();
    let bytes = line.as_bytes();
    let mut i = 0;
    while i + 1 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let rest = &line[i + 2..];
            match rest.find("]]") {
                Some(close) => {
                    let inner = &rest[..close];
                    if inner.contains('[') || inner.contains(']') {
                        // Malformed nesting — retry from just inside.
                        i += 2;
                        continue;
                    }
                    let (target, _) = split_display(inner.trim());
                    if !target.is_empty() {
                        out.push(Wikilink {
                            target: target.to_string(),
                            target_key: normalize_key(target),
                        });
                    }
                    i += close + 4;
                }
                None => break,
            }
        } else {
            i += 1;
        }
    }
    out
}

/// Splits `target | display`, yielding the resolution target.
fn split_display(inner: &str) -> (&str, Option<&str>) {
    match inner.split_once('|') {
        Some((target, _display)) => (target.trim(), Some(_display)),
        None => (inner, None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn parse(content: &str) -> Note {
        match parse_note(Path::new("notes/example.md"), content) {
            NoteParse::Parsed(note) => *note,
            NoteParse::Skipped(reason) => panic!("expected a parsed note, skipped: {reason:?}"),
        }
    }

    fn parse_skipped(content: &str) -> SkipReason {
        match parse_note(Path::new("notes/example.md"), content) {
            NoteParse::Parsed(note) => panic!("expected a skip, parsed: {note:?}"),
            NoteParse::Skipped(reason) => reason,
        }
    }

    const FULL_NOTE: &str = "---\ntitle: Auth Flow Decisions\ntype: project\ntags: [rust, mcp]\npermalink: auth-flow\ncreated: 2026-09-24T10:00:00Z\nmodified: '2026-09-24 20:50:00.123456+00:00'\nstatus: live\n---\n\n# Auth flow\n\n- [decision] Chose basic-memory over the official MCP memory server #architecture (PR #41)\n- [todo] Wire the cache into brief() (next task)\n- relates_to [[Portable Knowledge Layer]]\n- [ ] wire the cache into brief()\n\nSee [[auth_flow]] and [[Portable Knowledge Layer]] for context.\n";

    #[test]
    fn full_note_parses_every_feature() {
        let note = parse(FULL_NOTE);
        assert_eq!(note.title, "Auth Flow Decisions");
        assert_eq!(note.permalink, "auth-flow");
        assert_eq!(note.permalink_key, "auth-flow");
        assert_eq!(note.frontmatter.note_type.as_deref(), Some("project"));
        assert_eq!(note.frontmatter.tags, vec!["rust", "mcp"]);
        assert!(note.frontmatter.created.is_some());
        assert!(note.frontmatter.modified.is_some());
        assert_eq!(
            note.frontmatter.extras.get("status").map(|e| e.raw.clone()),
            Some("live".to_string())
        );

        assert_eq!(note.observations.len(), 2);
        let first = &note.observations[0];
        assert_eq!(first.category, "decision");
        assert_eq!(
            first.text,
            "Chose basic-memory over the official MCP memory server"
        );
        assert_eq!(first.tags, vec!["architecture"]);
        assert_eq!(first.context.as_deref(), Some("PR #41"));

        assert_eq!(note.relations.len(), 1);
        assert_eq!(note.relations[0].relation_type, "relates_to");
        assert_eq!(note.relations[0].target, "Portable Knowledge Layer");
        assert_eq!(note.relations[0].target_key, "portable-knowledge-layer");

        // Checkbox line is not an observation; its link is absent.
        assert_eq!(note.wikilinks.len(), 2);
        assert_eq!(note.wikilinks[0].target, "auth_flow");
        assert_eq!(note.wikilinks[0].target_key, "auth-flow");
        assert_eq!(note.wikilinks[1].target_key, "portable-knowledge-layer");
        assert!(note.warnings.is_empty());
        assert!(note.body.contains("# Auth flow"));
        assert_eq!(note.path, PathBuf::from("notes/example.md"));
    }

    #[test]
    fn frontmatter_block_list_and_quotes_parse() {
        let note = parse(
            "---\ntitle: \"Quoted: title\"\ntags:\n  - alpha\n  - beta # inline comment\nhomepage: https://example.com\n---\nbody\n",
        );
        assert_eq!(note.title, "Quoted: title");
        assert_eq!(note.frontmatter.tags, vec!["alpha", "beta"]);
        assert_eq!(
            note.frontmatter
                .extras
                .get("homepage")
                .map(|e| e.raw.clone()),
            Some("https://example.com".to_string())
        );
    }

    #[test]
    fn extras_preserve_arbitrary_fields() {
        let note = parse("---\ntitle: T\nmcp-server: basic-memory\nretries: 3\n---\n");
        assert_eq!(
            note.frontmatter
                .extras
                .get("mcp-server")
                .map(|e| e.raw.clone()),
            Some("basic-memory".to_string())
        );
        assert_eq!(
            note.frontmatter
                .extras
                .get("retries")
                .map(|e| e.raw.clone()),
            Some("3".to_string())
        );
    }

    #[test]
    fn nested_frontmatter_block_is_preserved_raw() {
        let note = parse("---\ntitle: T\nnested:\n  a: 1\n  b: 2\n---\n");
        assert_eq!(
            note.frontmatter.extras.get("nested").map(|e| e.raw.clone()),
            Some("  a: 1\n  b: 2".to_string())
        );
    }

    #[test]
    fn block_scalar_value_is_preserved_raw() {
        let note = parse("---\ntitle: T\ndescription: |\n  line one\n  line two\n---\n");
        assert_eq!(
            note.frontmatter
                .extras
                .get("description")
                .map(|e| e.raw.clone()),
            Some("  line one\n  line two".to_string())
        );
    }

    #[test]
    fn unterminated_frontmatter_skips_the_note() {
        let reason = parse_skipped("---\ntitle: Never Closed\nbody text");
        assert!(matches!(reason, SkipReason::MalformedFrontmatter(_)));
    }

    #[test]
    fn unparsable_frontmatter_line_skips_the_note() {
        let reason = parse_skipped("---\ntitle: Fine\njust some text without a colon\n---\n");
        assert!(matches!(reason, SkipReason::MalformedFrontmatter(_)));
    }

    #[test]
    fn leading_list_item_skips_the_note() {
        let reason = parse_skipped("---\n- orphan item\ntitle: T\n---\n");
        assert!(matches!(reason, SkipReason::MalformedFrontmatter(_)));
    }

    #[test]
    fn no_frontmatter_is_a_valid_note_with_fallbacks() {
        let note = parse("# Just Markdown\n\n- [note] survives #tag\n");
        assert_eq!(note.title, "example"); // file stem
        assert_eq!(note.permalink, "example");
        assert!(note.frontmatter.title.is_none());
        assert_eq!(note.observations.len(), 1);
    }

    #[test]
    fn duplicate_keys_warn_and_keep_last() {
        let note = parse("---\ntype: person\ntype: project\n---\n");
        assert_eq!(note.frontmatter.note_type.as_deref(), Some("project"));
        assert_eq!(note.warnings.len(), 1);
        assert!(note.warnings[0].contains("duplicate"));
    }

    #[test]
    fn unparsable_date_warns_but_note_survives() {
        let note = parse("---\ntitle: T\ncreated: not-a-date\n---\n");
        assert!(note.frontmatter.created.is_none());
        assert_eq!(note.warnings.len(), 1);
        assert!(note.warnings[0].contains("unparsable"));
    }

    #[test]
    fn checkbox_tasks_are_not_observations() {
        let note = parse("- [ ] plain task\n- [x] done task\n- [X] done task caps\n");
        assert!(note.observations.is_empty());
    }

    #[test]
    fn observation_without_context_or_tags() {
        let note = parse("- [note] bare observation\n");
        let obs = &note.observations[0];
        assert_eq!(obs.text, "bare observation");
        assert!(obs.tags.is_empty());
        assert!(obs.context.is_none());
    }

    #[test]
    fn observation_empty_parens_are_not_context() {
        let note = parse("- [note] Deployed foo() to prod\n");
        let obs = &note.observations[0];
        assert_eq!(obs.text, "Deployed foo() to prod");
        assert!(obs.context.is_none());
    }

    #[test]
    fn observation_tags_need_word_boundary() {
        let note = parse("- [note] sha#hash and #real-tag (ctx)\n");
        let obs = &note.observations[0];
        assert_eq!(obs.tags, vec!["real-tag"]);
        assert_eq!(obs.text, "sha#hash and");
        assert_eq!(obs.context.as_deref(), Some("ctx"));
    }

    #[test]
    fn relation_line_is_not_double_counted_as_wikilink() {
        let note = parse("- relates_to [[Portable Knowledge Layer]]\n");
        assert_eq!(note.relations.len(), 1);
        assert!(note.wikilinks.is_empty());
    }

    #[test]
    fn relation_with_display_alias_uses_target() {
        let note = parse("- relates_to [[auth-flow|the auth note]]\n");
        assert_eq!(note.relations[0].target, "auth-flow");
        assert_eq!(note.relations[0].target_key, "auth-flow");
    }

    #[test]
    fn malformed_and_empty_wikilinks_are_skipped() {
        let note = parse("[[unclosed stays prose\n[[]] and [[ ]] are empty\n[[a[[b]] yields b\n");
        let targets: Vec<&str> = note.wikilinks.iter().map(|w| w.target.as_str()).collect();
        assert_eq!(targets, vec!["b"]);
    }

    #[test]
    fn dangling_links_are_ordinary_values() {
        let note = parse("- relates_to [[No Such Note Ever]]\n\nsee [[Ghost Note]]\n");
        assert_eq!(note.relations[0].target, "No Such Note Ever");
        assert_eq!(note.wikilinks[0].target, "Ghost Note");
        assert!(note.warnings.is_empty());
    }

    #[test]
    fn crlf_input_parses() {
        let note = parse("---\r\ntitle: CRLF\r\n---\r\n- [note] works\r\n");
        assert_eq!(note.title, "CRLF");
        assert_eq!(note.observations.len(), 1);
    }

    #[test]
    fn bom_is_stripped() {
        let note = parse("\u{feff}---\ntitle: Bom\n---\n");
        assert_eq!(note.title, "Bom");
    }

    #[test]
    fn empty_note_is_valid() {
        let note = parse("");
        assert_eq!(note.title, "example");
        assert!(note.body.is_empty());
        assert!(note.observations.is_empty());
    }

    #[test]
    fn document_is_never_fatal() {
        // A pathological document must still return, never panic.
        for hostile in [
            "---\n---\n",
            "---\n:\n---\n",
            "---\nkey: [unclosed\n---\n",
            "[[[[[[",
            "]]]]]]",
            "- \n- [ ]\n- [category]\n",
            "---\ntags:\n  -\n  - #\n---\n",
            "---\n# only a comment\n---\n",
        ] {
            let _ = parse_note(Path::new("x.md"), hostile);
        }
    }
}
