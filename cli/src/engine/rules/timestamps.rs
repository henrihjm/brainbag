//! `timestamps.order` — the engine-owned timestamp sanity check.

use time::format_description::well_known::Rfc3339;
use time::macros::format_description;
use time::OffsetDateTime;

use crate::engine::report::Finding;
use crate::engine::rules::Rule;
use crate::engine::severity::Severity;
use crate::engine::store::Store;

/// The lenient timestamp grammar: RFC 3339 with offset (what the engine
/// writes), plus date-only and offset-less forms hand editors produce. Naive
/// forms compare as UTC.
fn parse_timestamp(raw: &str) -> Option<OffsetDateTime> {
    if let Ok(timestamp) = OffsetDateTime::parse(raw, &Rfc3339) {
        return Some(timestamp);
    }
    if let Ok(date) = time::Date::parse(raw, &DATE_ONLY) {
        return Some(time::PlainDateTime::new(date, time::Time::MIDNIGHT).assume_utc());
    }
    if let Ok(naive) = time::PlainDateTime::parse(raw, &NAIVE_T) {
        return Some(naive.assume_utc());
    }
    time::PlainDateTime::parse(raw, &NAIVE_SPACE)
        .map(|naive| naive.assume_utc())
        .ok()
}

const DATE_ONLY: &[time::format_description::FormatItem] =
    format_description!("[year]-[month]-[day]");
const NAIVE_T: &[time::format_description::FormatItem] =
    format_description!("[year]-[month]-[day]T[hour]:[minute]:[second]");
const NAIVE_SPACE: &[time::format_description::FormatItem] =
    format_description!("[year]-[month]-[day] [hour]:[minute]:[second]");

pub struct TimestampsOrder;

impl Rule for TimestampsOrder {
    fn id(&self) -> &'static str {
        "timestamps.order"
    }

    fn severity(&self) -> Severity {
        Severity::Warning
    }

    /// Both engine-owned fields present: unparseable values and `modified`
    /// earlier than `created` both warn. One field alone has nothing to
    /// contradict.
    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter_map(|note| {
                let created = note.string_field("created")?;
                let modified = note.string_field("modified")?;
                let parsed_created = parse_timestamp(created);
                let parsed_modified = parse_timestamp(modified);
                let message = match (parsed_created, parsed_modified) {
                    (None, _) => Some(format!(
                        "created value '{created}' is not a parseable ISO-8601 timestamp"
                    )),
                    (Some(_), None) => Some(format!(
                        "modified value '{modified}' is not a parseable ISO-8601 timestamp"
                    )),
                    (Some(created), Some(modified)) if modified < created => Some(format!(
                        "modified '{modified}' is earlier than created '{created}'"
                    )),
                    _ => None,
                };
                message.map(|message| {
                    Finding::new(
                        self.id(),
                        self.severity(),
                        note.path.clone(),
                        note.line_of_key("modified")
                            .or_else(|| note.line_of_key("created")),
                        message,
                    )
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::parse_timestamp;

    #[test]
    fn parses_the_documented_forms() {
        assert!(parse_timestamp("2026-08-01T14:30:00Z").is_some());
        assert!(parse_timestamp("2026-08-01T14:30:00+03:00").is_some());
        assert!(parse_timestamp("2026-08-01").is_some());
        assert!(parse_timestamp("2026-08-01T14:30:00").is_some());
        assert!(parse_timestamp("2026-08-01 14:30:00").is_some());
        assert!(parse_timestamp("not a timestamp").is_none());
        assert!(parse_timestamp("2026-13-40T99:00:00Z").is_none());
    }

    #[test]
    fn offset_and_naive_forms_compare_on_the_instant() {
        let earlier = parse_timestamp("2026-08-01T14:30:00Z").expect("earlier");
        let later = parse_timestamp("2026-08-10 09:15:00").expect("later");
        assert!(earlier < later);
        // 23:30 at +09:00 is 14:30 UTC — the same instant the offset form names.
        let tokyo = parse_timestamp("2026-08-01T23:30:00+09:00").expect("tokyo");
        assert_eq!(tokyo, earlier);
    }
}
