//! Minimal ISO-8601 timestamp parsing for frontmatter `created`/`modified`.
//!
//! basic-memory 0.23.2 stores these fields as ISO-8601 strings and parses them
//! with `datetime.fromisoformat` (see upstream `entity_parser._parse_frontmatter_timestamp`).
//! Date-only and offset-naive values there mean local wall-clock time; this
//! engine treats them as UTC — a constant-offset simplification that is
//! immaterial at the 90-day staleness scale.

/// Parse an ISO-8601 date or date-time into Unix epoch seconds.
///
/// Accepts `YYYY-MM-DD` and `YYYY-MM-DD[T ]HH:MM[:SS][.fff…]` with an
/// optional trailing `Z`, `+HH`, `+HH:MM`, or `-HH:MM` offset. Returns `None`
/// for anything else.
pub fn parse_iso8601_epoch(s: &str) -> Option<i64> {
    let s = s.trim();
    let bytes = s.as_bytes();
    if bytes.len() < 10 {
        return None;
    }
    let (date_part, rest) = bytes.split_at(10);

    // Date: YYYY-MM-DD with ASCII digits.
    if date_part[4] != b'-' || date_part[7] != b'-' {
        return None;
    }
    for &b in date_part {
        if !(b.is_ascii_digit() || b == b'-') {
            return None;
        }
    }
    let year: i64 = s.get(0..4)?.parse().ok()?;
    let month: u32 = s.get(5..7)?.parse().ok()?;
    let day: u32 = s.get(8..10)?.parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    if !(1..=days_in_month(year, month)).contains(&day) {
        return None;
    }

    // Time defaults to midnight.
    let mut hour: i64 = 0;
    let mut minute: i64 = 0;
    let mut second: i64 = 0;
    let mut rest = rest;

    if !rest.is_empty() {
        // Separator: 'T'/'t' or a single space.
        let sep = rest[0];
        if sep == b'T' || sep == b't' || sep == b' ' {
            rest = &rest[1..];
        } else {
            return None;
        }
        let time_str = std::str::from_utf8(rest).ok()?;
        let (time_part, offset) = split_offset(time_str)?;
        let digits: Vec<&str> = time_part.split(':').collect();
        if digits.is_empty() || digits.len() > 3 {
            return None;
        }
        // Allow a fractional-seconds tail on the last component.
        let mut comps: Vec<i64> = Vec::with_capacity(digits.len());
        for (i, d) in digits.iter().enumerate() {
            let mut d = *d;
            if i + 1 == digits.len() {
                if let Some(dot) = d.find('.') {
                    let frac = &d[dot + 1..];
                    if frac.is_empty() || !frac.bytes().all(|b| b.is_ascii_digit()) {
                        return None;
                    }
                    d = &d[..dot];
                }
            }
            if d.is_empty() || !d.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            comps.push(d.parse().ok()?);
        }
        hour = *comps.first()?;
        if !(0..=23).contains(&hour) {
            return None;
        }
        if comps.len() > 1 {
            minute = comps[1];
            if !(0..=59).contains(&minute) {
                return None;
            }
        }
        if comps.len() > 2 {
            second = comps[2];
            if !(0..=59).contains(&second) {
                return None;
            }
        }
        if let Some((sign, secs)) = offset {
            hour -= sign * (secs / 3600);
            minute -= sign * ((secs % 3600) / 60);
        }
    }

    let day_secs = hour * 3600 + minute * 60 + second;
    Some(days_from_civil(year, month, day) * 86_400 + day_secs)
}

/// Split a trailing UTC offset (`Z`, `+HH`, `+HH:MM`, `-HH:MM`) from the rest,
/// returning it as `(sign, offset_seconds)`; `None` offset means "no offset".
fn split_offset(s: &str) -> Option<(&str, Option<(i64, i64)>)> {
    if s.is_empty() {
        return Some((s, None));
    }
    let (head, tail) = s.split_at(s.len() - 1);
    if tail.eq_ignore_ascii_case("z") {
        return Some((head, Some((1, 0))));
    }
    for (idx, ch) in s.char_indices() {
        if ch == '+' || ch == '-' {
            let sign = if ch == '+' { 1 } else { -1 };
            let off = &s[idx + 1..];
            let secs = match off.split_once(':') {
                Some((h, m)) => {
                    let h: i64 = h.parse().ok()?;
                    let m: i64 = m.parse().ok()?;
                    h * 3600 + m * 60
                }
                None => match off.len() {
                    // Compact ISO-8601 forms: ±HH or ±HHMM.
                    2 => {
                        let h: i64 = off.parse().ok()?;
                        h * 3600
                    }
                    4 => {
                        let h: i64 = off.get(0..2)?.parse().ok()?;
                        let m: i64 = off.get(2..4)?.parse().ok()?;
                        h * 3600 + m * 60
                    }
                    _ => return None,
                },
            };
            return Some((&s[..idx], Some((sign, secs))));
        }
    }
    // No offset marker: the whole remainder must be the time.
    Some((s, None))
}

fn is_leap_year(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn days_in_month(y: i64, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(y) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400; // [0, 399]
    let mp = i64::from(if m > 2 { m - 3 } else { m + 9 });
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1; // [0, 365]
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy; // [0, 146096]
    era * 146_097 + doe - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_epoch_zero() {
        assert_eq!(parse_iso8601_epoch("1970-01-01"), Some(0));
        assert_eq!(parse_iso8601_epoch("1970-01-01T00:00:00Z"), Some(0));
    }

    #[test]
    fn parses_known_timestamp() {
        // 2020-01-01T00:00:00Z
        assert_eq!(parse_iso8601_epoch("2020-01-01"), Some(1_577_836_800));
        assert_eq!(
            parse_iso8601_epoch("2020-01-01T00:00:00+00:00"),
            Some(1_577_836_800)
        );
        assert_eq!(
            parse_iso8601_epoch("2020-01-01T00:00:00.123456Z"),
            Some(1_577_836_800)
        );
    }

    #[test]
    fn applies_offset() {
        // +02:00 moves the instant two hours earlier.
        assert_eq!(
            parse_iso8601_epoch("2020-01-01T00:00:00+02:00"),
            Some(1_577_836_800 - 7_200)
        );
        assert_eq!(
            parse_iso8601_epoch("2020-01-01T00:00:00-02:00"),
            Some(1_577_836_800 + 7_200)
        );
    }

    #[test]
    fn parses_leap_day() {
        assert!(parse_iso8601_epoch("2024-02-29").is_some());
        assert!(parse_iso8601_epoch("2023-02-29").is_none());
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_iso8601_epoch("").is_none());
        assert!(parse_iso8601_epoch("not-a-date").is_none());
        assert!(parse_iso8601_epoch("2020-13-01").is_none());
        assert!(parse_iso8601_epoch("2020-00-01").is_none());
        assert!(parse_iso8601_epoch("2020-01-32").is_none());
        assert!(parse_iso8601_epoch("2020-01-01T25:00:00").is_none());
        assert!(parse_iso8601_epoch("2020-01-01T00:60:00").is_none());
        assert!(parse_iso8601_epoch("2020/01/01").is_none());
    }
}
