import Foundation

/// Turns a raw capture string into a valid, collision-safe note definition.
///
/// Convention from AGENTS.md: the first line is the title, basic-memory
/// derives a kebab-case permalink from it, and one topic belongs in one note.
public enum QuickCapture {
    /// A capture ready to be written to the store.
    ///
    /// `slug` is the kebab-case base slug — `NoteWriter` resolves collisions
    /// at write time by appending `-2`, `-3`, … to the file name, because only
    /// the writer sees what already exists on disk.
    public struct CapturedNote: Equatable, Sendable {
        /// Human title (first line, or the timestamped fallback).
        public let title: String

        /// Kebab-case base slug for the file name.
        public let slug: String

        /// Full Markdown file contents.
        public let markdown: String

        public init(title: String, slug: String, markdown: String) {
            self.title = title
            self.slug = slug
            self.markdown = markdown
        }
    }

    /// Footer line appended to every capture, marking the entry point.
    static let captureFooter = "*captured by brainbag menubar*"

    /// Builds a note from a capture string, or `nil` when the capture is
    /// empty — nothing should be written, and that is not an error.
    ///
    /// The first line becomes the title; the remaining lines are the body.
    /// A capture that starts with a blank line came without a title, so it
    /// gets the timestamped fallback title and keeps the whole text as body.
    public static func note(from text: String, now: Date) -> CapturedNote? {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }

        let lines = splitLines(text)
        var title: String
        var bodyLines: [String]
        if (lines.first ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            title = fallbackTitle(for: now)
            bodyLines = lines
        } else {
            title = lines[0].trimmingCharacters(in: .whitespacesAndNewlines)
            bodyLines = Array(lines.dropFirst())
        }

        var slug = kebabSlug(from: title)
        if slug.isEmpty {
            // A title of pure punctuation has no permalink — fall back
            // wholesale and keep the original text in the body.
            title = fallbackTitle(for: now)
            slug = kebabSlug(from: title)
            bodyLines = lines
        }

        var markdown = "# \(title)\n"
        let body = bodyLines.joined(separator: "\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if !body.isEmpty {
            markdown += "\n\(body)\n"
        }
        markdown += "\n\(captureFooter)\n"

        return CapturedNote(title: title, slug: slug, markdown: markdown)
    }

    /// Kebab-case slug per AGENTS.md: lowercase, runs of non-alphanumerics
    /// become a single dash, dashes trimmed from both ends.
    public static func kebabSlug(from title: String) -> String {
        var slug = ""
        var lastWasDash = true // also suppresses a leading dash
        for character in title.lowercased() {
            if character.isLetter || character.isNumber {
                slug.append(character)
                lastWasDash = false
            } else if !lastWasDash {
                slug.append("-")
                lastWasDash = true
            }
        }
        while slug.hasSuffix("-") {
            slug.removeLast()
        }
        return slug
    }

    /// Timestamped fallback title. Fixed to UTC + POSIX locale so the slug is
    /// deterministic regardless of the machine's time zone or locale — it is
    /// a unique-ifier, not a local clock.
    static func fallbackTitle(for date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyy-MM-dd HH-mm"
        return "Quick capture " + formatter.string(from: date)
    }

    /// Splits on `\n`, tolerating `\r\n` endings, keeping empty lines.
    static func splitLines(_ text: String) -> [String] {
        text.split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "\r")) }
    }
}
