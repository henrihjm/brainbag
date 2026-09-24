//! Frontmatter model and round-trip.
//!
//! Contract pinned against basic-memory 0.23.2 (NOTE-FORMAT.md + `schemas.py`,
//! upstream commit `c0bd87c`):
//!
//! - Standard fields are `title`, `type`, `tags`, `permalink`; `created` and
//!   `modified` ride along as metadata when present.
//! - Any key outside that set is a custom field ("entity_metadata" upstream)
//!   and must survive a load/save cycle verbatim.
//! - Values normalize per upstream `normalize_frontmatter_value`: dates,
//!   numbers, and booleans become strings; lists and mappings are preserved.
//! - `tags` may be a list or a comma-separated string.

use serde_yaml::{Mapping, Value};

/// Structured view over a note's YAML frontmatter.
///
/// The raw mapping is retained in file order so unknown fields round-trip
/// byte-for-byte at the value level.
#[derive(Debug, Clone, PartialEq)]
pub struct Frontmatter {
    raw: Mapping,
}

impl Default for Frontmatter {
    fn default() -> Self {
        Self::empty()
    }
}

impl Frontmatter {
    pub fn empty() -> Self {
        Self {
            raw: Mapping::new(),
        }
    }

    pub fn from_mapping(raw: Mapping) -> Self {
        Self { raw }
    }

    pub fn is_empty(&self) -> bool {
        self.raw.is_empty()
    }

    /// The full mapping, in file order.
    pub fn raw(&self) -> &Mapping {
        &self.raw
    }

    pub fn title(&self) -> Option<&str> {
        self.str_field("title")
    }

    pub fn note_type(&self) -> Option<&str> {
        self.str_field("type")
    }

    pub fn permalink(&self) -> Option<&str> {
        self.str_field("permalink")
    }

    pub fn created(&self) -> Option<&str> {
        self.str_field("created")
    }

    pub fn modified(&self) -> Option<&str> {
        self.str_field("modified")
    }

    /// `tags` normalized to a list of strings; accepts a YAML list or a
    /// comma-separated string (both documented upstream).
    pub fn tags(&self) -> Vec<String> {
        match self.raw.get(Value::String("tags".into())) {
            Some(Value::Sequence(items)) => items.iter().map(value_to_tag).collect(),
            Some(Value::String(s)) => s
                .split(',')
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .collect(),
            _ => Vec::new(),
        }
    }

    /// Iterate over custom (non-standard) fields in file order.
    pub fn extra(&self) -> impl Iterator<Item = (&str, &Value)> {
        const STANDARD: [&str; 4] = ["title", "type", "tags", "permalink"];
        self.raw.iter().filter_map(|(k, v)| {
            let key = k.as_str()?;
            (!STANDARD.contains(&key)).then_some((key, v))
        })
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        self.raw.get(Value::String(key.into()))
    }

    /// Set a field, replacing in place when the key already exists so file
    /// order survives an edit.
    pub fn set(&mut self, key: &str, value: Value) {
        let key = Value::String(key.into());
        let mut rebuilt = Mapping::new();
        let mut replaced = false;
        for (k, v) in self.raw.iter() {
            if *k == key {
                rebuilt.insert(key.clone(), value.clone());
                replaced = true;
            } else {
                rebuilt.insert(k.clone(), v.clone());
            }
        }
        if !replaced {
            rebuilt.insert(key, value);
        }
        self.raw = rebuilt;
    }

    pub fn remove(&mut self, key: &str) {
        self.raw.remove(Value::String(key.into()));
    }

    fn str_field(&self, key: &str) -> Option<&str> {
        match self.get(key) {
            Some(Value::String(s)) => {
                let trimmed = s.trim();
                (!trimmed.is_empty()).then_some(trimmed)
            }
            _ => None,
        }
    }
}

/// Upstream normalizes scalars to strings: numbers and booleans become
/// strings, dates arrive as strings already.
fn value_to_tag(value: &Value) -> String {
    match value {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Null => String::new(),
        other => serde_yaml::to_string(other)
            .unwrap_or_default()
            .trim()
            .to_string(),
    }
}

/// Parse YAML text (the body between the `---` fences) into an ordered
/// mapping. Errors carry the serde_yaml message for the health panel.
pub fn parse_yaml_mapping(text: &str) -> Result<Mapping, String> {
    if text.trim().is_empty() {
        return Ok(Mapping::new());
    }
    match serde_yaml::from_str::<Value>(text) {
        Ok(Value::Mapping(map)) => Ok(map),
        Ok(Value::Null) => Ok(Mapping::new()),
        Ok(_) => Err("frontmatter must be a YAML mapping".into()),
        Err(e) => Err(e.to_string()),
    }
}

/// Serialize a mapping to YAML for use between `---` fences.
pub fn mapping_to_yaml(raw: &Mapping) -> String {
    let value = Value::Mapping(raw.clone());
    serde_yaml::to_string(&value).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fm(yaml: &str) -> Frontmatter {
        Frontmatter::from_mapping(parse_yaml_mapping(yaml).expect("yaml parses"))
    }

    #[test]
    fn reads_standard_fields() {
        let f = fm("title: Coffee Brewing\ntype: note\ntags:\n- coffee\n- brewing\npermalink: coffee-brewing\n");
        assert_eq!(f.title(), Some("Coffee Brewing"));
        assert_eq!(f.note_type(), Some("note"));
        assert_eq!(f.permalink(), Some("coffee-brewing"));
        assert_eq!(f.tags(), vec!["coffee", "brewing"]);
    }

    #[test]
    fn comma_separated_tags_string() {
        let f = fm("tags: coffee, brewing");
        assert_eq!(f.tags(), vec!["coffee", "brewing"]);
    }

    #[test]
    fn extra_fields_are_visible_and_ordered() {
        let f = fm("title: T\nstatus: active\nsource: wikipedia\n");
        let extras: Vec<(&str, &str)> = f
            .extra()
            .filter_map(|(k, v)| v.as_str().map(|s| (k, s)))
            .collect();
        assert_eq!(extras, vec![("status", "active"), ("source", "wikipedia")]);
    }

    #[test]
    fn set_replaces_in_place_keeping_order() {
        let mut f = fm("title: T\nstatus: active\nsource: wikipedia\n");
        f.set("status", Value::String("inactive".into()));
        f.set("added", Value::String("new".into()));
        let keys: Vec<String> = f
            .raw()
            .iter()
            .filter_map(|(k, _)| k.as_str().map(String::from))
            .collect();
        assert_eq!(keys, vec!["title", "status", "source", "added"]);
        assert_eq!(f.get("status"), Some(&Value::String("inactive".into())));
    }

    #[test]
    fn malformed_yaml_reports_error() {
        assert!(parse_yaml_mapping("title: [unclosed").is_err());
        assert!(parse_yaml_mapping("- just\n- a list").is_err());
        assert!(parse_yaml_mapping("").unwrap().is_empty());
    }

    #[test]
    fn yaml_round_trip_preserves_unknown_field_values() {
        let f = fm("title: T\nstatus: active\ncount: 42\nflag: true\nwhen: 2026-09-24\nnested:\n  a: 1\n  b:\n  - x\n  - y\n");
        let back = parse_yaml_mapping(&mapping_to_yaml(f.raw())).unwrap();
        assert_eq!(&back, f.raw());
        // Strings that look like dates stay strings through the cycle.
        assert_eq!(
            back.get(Value::String("when".into())),
            Some(&Value::String("2026-09-24".into()))
        );
    }
}
