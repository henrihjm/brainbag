// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! Round-trip property tests — the spec's acceptance criterion #1.
//!
//! Files are the source of truth: parse → write must reproduce the original
//! bytes, including basic-memory's own keys (`permalink`, `type`, `created`),
//! unknown keys, comments, quoting style, and key order. Generators produce
//! basic-memory-shaped documents with randomized unknown keys, orderings,
//! tag forms, and bodies. When generated frontmatter is not valid YAML the
//! engine must refuse it (never guess); the identity property is skipped for
//! that case because there is nothing to write back.

use brainbag_lib::frontmatter::{self, NoteDoc, NoteWrite};
use proptest::prelude::*;

/// Printable, single-line YAML value bodies. The identity property holds for
/// any parseable frontmatter (values are spliced, never reserialized), but
/// keeping values single-line keeps most generated documents parseable so
/// the property exercises real work instead of skipping.
fn yaml_value() -> impl Strategy<Value = String> {
    prop_oneof![
        3 => "[a-zA-Z0-9][a-zA-Z0-9 ._/-]{0,30}",
        // Printable ASCII only (whitelisted ranges): YAML refuses control
        // characters including DEL and the C1 range, and the engine's
        // flag-don't-guess refusal for those files is covered by the
        // invalid-YAML unit tests instead.
        1 => "'[\x20-\x26\x28-\x7e]{0,30}'",
        // Backslash excluded from double-quoted values: YAML treats it as an
        // escape introducer, so `\A` would be an invalid escape. Single-quoted
        // style is literal, so backslash is safe there.
        1 => "\"[\x20-\x21\x23-\x5b\x5d-\x7e]{0,30}\"",
    ]
}

/// Keys: basic-memory's own system fields, a title, plus unknown keys the
/// app must never touch. A generated duplicate of the owned `tags` key is
/// renamed so documents stay parseable (duplicate keys are covered
/// explicitly in the unit tests).
fn yaml_key() -> impl Strategy<Value = String> {
    prop_oneof![
        2 => Just("permalink".to_string()),
        2 => Just("type".to_string()),
        2 => Just("created".to_string()),
        1 => Just("updated".to_string()),
        1 => Just("title".to_string()),
        4 => "[a-z][a-z0-9_-]{0,10}".prop_map(|k| {
            if k == "tags" {
                "tagx".to_string()
            } else {
                k
            }
        }),
    ]
}

/// One frontmatter line: `key: value`, a YAML comment, or blank — comments
/// and blank lines are exactly what a reserializing writer would destroy.
fn fm_line() -> impl Strategy<Value = String> {
    prop_oneof![
        6 => (yaml_key(), yaml_value()).prop_map(|(k, v)| format!("{k}: {v}")),
        2 => Just(String::from("# hand-written comment")),
        1 => Just(String::new()),
    ]
}

/// Tags as the UI might send them: 0-4 short tokens.
fn tags() -> impl Strategy<Value = Vec<String>> {
    prop::collection::vec("[a-z][a-z0-9-]{0,12}", 0..=4)
}

/// A tags block in one of the forms real files use: canonical block list,
/// compact block list, or flow sequence. All parse; the splice replaces
/// only these lines.
fn tags_block(tag_list: &[String]) -> String {
    if tag_list.is_empty() {
        return String::new();
    }
    match tag_list.len() % 3 {
        0 => format!("tags: [{}]", tag_list.join(", ")),
        1 => format!("tags: {}", tag_list.join(", ")),
        _ => {
            let mut s = String::from("tags:\n");
            for tag in tag_list {
                s.push_str(&format!("- {tag}\n"));
            }
            s
        }
    }
}

/// A full file: mostly frontmatter (2-8 lines) + a body of 0-8 lines.
fn arbitrary_note() -> impl Strategy<Value = String> {
    (
        proptest::bool::weighted(0.9),
        prop::collection::vec(fm_line(), 2..=8),
        tags(),
        prop::collection::vec("[^\n]{0,60}", 0..=8),
        proptest::bool::weighted(0.3),
    )
        .prop_map(|(has_fm, lines, tag_list, body_lines, trailing_newline)| {
            let mut body = body_lines.join("\n");
            if trailing_newline && !body.is_empty() {
                body.push('\n');
            }
            if has_fm {
                let mut fm = lines.join("\n");
                fm.push('\n');
                fm.push_str(&tags_block(&tag_list));
                if !fm.ends_with('\n') {
                    fm.push('\n');
                }
                format!("---\n{fm}---\n{body}")
            } else {
                body
            }
        })
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    /// The core integrity property: writing a note back with unchanged tags
    /// and body must reproduce the original bytes exactly. This is what the
    /// UI's save path relies on for a no-op save.
    #[test]
    fn noop_write_is_byte_identical(file in arbitrary_note()) {
        let raw = frontmatter::split(&file);
        // Unparseable generated YAML (e.g. duplicate keys): the engine refuses
        // to guess, so there is nothing to render — refusal itself is asserted
        // by the invalid-YAML unit tests.
        if let Ok(doc) = frontmatter::parse(raw.frontmatter.as_deref().unwrap_or("")) {
            let out = frontmatter::render(
                &raw,
                &NoteWrite { frontmatter: doc, body: raw.body.clone() },
            )
            .expect("render of a parseable note must succeed");
            prop_assert_eq!(out, file);
        }
    }

    /// Retagging replaces only the tags block: the body is untouched, the
    /// new tags read back exactly, and every other key keeps its value AND
    /// its document order.
    #[test]
    fn retag_replaces_only_the_tags_block(file in arbitrary_note(), new_tags in tags()) {
        let raw = frontmatter::split(&file);
        if let Ok(doc) = frontmatter::parse(raw.frontmatter.as_deref().unwrap_or("")) {
            let original_rest: Vec<(String, serde_yaml::Value)> =
                doc.rest.iter().map(|(k, v)| (k.clone(), v.clone())).collect();

            let out = frontmatter::render(
                &raw,
                &NoteWrite {
                    frontmatter: NoteDoc { tags: new_tags.clone(), rest: doc.rest },
                    body: raw.body.clone(),
                },
            )
            .expect("render of a parseable note must succeed");

            let out_raw = frontmatter::split(&out);
            prop_assert_eq!(&out_raw.body, &raw.body);
            let out_doc = frontmatter::parse(out_raw.frontmatter.as_deref().unwrap_or(""))
                .expect("rendered output must parse back");
            prop_assert_eq!(out_doc.tags, new_tags);
            // Order + values of app-foreign keys survive the write.
            let out_rest: Vec<(String, serde_yaml::Value)> =
                out_doc.rest.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
            prop_assert_eq!(original_rest, out_rest);
        }
    }

    /// The exact basic-memory shape from the spec: system keys, an unknown
    /// key, comments, and a block-style tags list. A no-op write is
    /// byte-identical; a retag changes nothing but the tags lines.
    #[test]
    fn basic_memory_fixture_shape_round_trips(
        unknown_key in "[a-z][a-z0-9_-]{0,10}",
        unknown_value in yaml_value(),
        new_tags in tags(),
    ) {
        // Unknown keys must not collide with the fixture's own keys (or the
        // app-owned `tags`), which would make the YAML a duplicate-key file.
        let unknown_key = match unknown_key.as_str() {
            "permalink" | "type" | "created" | "updated" | "tags" => {
                "custom-field".to_string()
            }
            _ => unknown_key,
        };
        let file = format!(
            "---\npermalink: note/abc123\ntype: note\ncreated: '2026-09-24T10:30:00.000000Z'\n{unknown_key}: {unknown_value}\n# a comment between keys\nupdated: '2026-09-24T11:00:00.000000Z'\ntags:\n- work\n- project\n---\n# Heading\n\nSome body text.\n"
        );
        let raw = frontmatter::split(&file);
        let doc = frontmatter::parse(raw.frontmatter.as_deref().unwrap_or(""))
            .expect("fixture shape must parse");

        let noop = frontmatter::render(
            &raw,
            &NoteWrite { frontmatter: doc.clone(), body: raw.body.clone() },
        )
        .expect("render must succeed");
        prop_assert_eq!(noop, file);

        let retagged = frontmatter::render(
            &raw,
            &NoteWrite {
                frontmatter: NoteDoc { tags: new_tags.clone(), ..doc },
                body: raw.body.clone(),
            },
        )
        .expect("render must succeed");
        let retagged_raw = frontmatter::split(&retagged);
        prop_assert_eq!(&retagged_raw.body, &raw.body);
        let retagged_doc = frontmatter::parse(retagged_raw.frontmatter.as_deref().unwrap_or(""))
            .expect("retagged output must parse");
        prop_assert_eq!(retagged_doc.tags, new_tags);
        prop_assert_eq!(
            retagged_doc.rest.get("permalink").and_then(|v| v.as_str()),
            Some("note/abc123")
        );
    }
}
