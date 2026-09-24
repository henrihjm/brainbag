import Foundation

/// Block-level structure of a Markdown document for the Reader: enough of
/// the grammar to style headings, lists, code fences, quotes, and dividers
/// without a third-party parser. Inline runs (bold, links, code spans) are
/// left to the native AttributedString pipeline in `MarkdownText`.
enum MarkdownBlocks {
    enum Block: Equatable {
        case heading(level: Int, text: String)
        case paragraph(String)
        /// Bullets normalize to "•"; ordered lists keep their own marker so
        /// the numbering reads correctly.
        case listItem(marker: String, text: String)
        case quote(String)
        case code(language: String?, text: String)
        case divider
    }

    static func parse(_ markdown: String) -> [Block] {
        var blocks: [Block] = []
        var paragraph: [String] = []

        func flushParagraph() {
            guard !paragraph.isEmpty else { return }
            blocks.append(.paragraph(paragraph.joined(separator: " ")))
            paragraph = []
        }

        var codeLines: [String] = []
        var codeLanguage: String?
        var inCodeFence = false

        for rawLine in markdown.split(separator: "\n", omittingEmptySubsequences: false) {
            let line = String(rawLine)

            if inCodeFence {
                if isFenceClose(line) {
                    blocks.append(.code(language: codeLanguage, text: codeLines.joined(separator: "\n")))
                    codeLines = []
                    codeLanguage = nil
                    inCodeFence = false
                } else {
                    codeLines.append(line)
                }
                continue
            }

            if let language = fenceOpen(line) {
                flushParagraph()
                inCodeFence = true
                codeLanguage = language
                continue
            }

            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty {
                flushParagraph()
                continue
            }

            if let heading = headingLevel(trimmed) {
                flushParagraph()
                blocks.append(.heading(level: heading.level, text: heading.text))
                continue
            }

            if isDivider(trimmed) {
                flushParagraph()
                blocks.append(.divider)
                continue
            }

            if trimmed.hasPrefix(">") {
                flushParagraph()
                let content = trimmed.dropFirst().trimmingCharacters(in: .whitespaces)
                blocks.append(.quote(String(content)))
                continue
            }

            if let item = parseListItem(trimmed) {
                flushParagraph()
                blocks.append(.listItem(marker: item.marker, text: item.text))
                continue
            }

            paragraph.append(trimmed)
        }

        if inCodeFence {
            // Unterminated fence: keep the text visible rather than dropping it.
            blocks.append(.code(language: codeLanguage, text: codeLines.joined(separator: "\n")))
        }
        flushParagraph()
        return blocks
    }

    // MARK: - Line classifiers

    private static func fenceOpen(_ line: String) -> String? {
        for fence in ["```", "~~~"] where line.hasPrefix(fence) {
            let language = line.dropFirst(fence.count).trimmingCharacters(in: .whitespaces)
            return language.isEmpty ? nil : language
        }
        return nil
    }

    private static func isFenceClose(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        return trimmed == "```" || trimmed == "~~~"
    }

    private static func headingLevel(_ line: String) -> (level: Int, text: String)? {
        guard line.hasPrefix("#") else { return nil }
        let level = line.prefix(while: { $0 == "#" }).count
        guard level >= 1, level <= 6 else { return nil }
        let remainder = line.dropFirst(level).trimmingCharacters(in: .whitespaces)
        guard !remainder.isEmpty else { return nil }
        return (level, remainder)
    }

    private static func isDivider(_ line: String) -> Bool {
        line == "---" || line == "***" || line == "___"
    }

    private static func parseListItem(_ line: String) -> (marker: String, text: String)? {
        for bullet in ["- ", "* ", "+ "] where line.hasPrefix(bullet) {
            let text = line.dropFirst(bullet.count).trimmingCharacters(in: .whitespaces)
            if !text.isEmpty { return ("•", text) }
        }

        let digits = line.prefix(while: { $0.isNumber })
        if !digits.isEmpty {
            let after = line.dropFirst(digits.count)
            if after.hasPrefix(". ") || after.hasPrefix(") ") {
                let text = after.dropFirst(2).trimmingCharacters(in: .whitespaces)
                if !text.isEmpty { return ("\(digits).", text) }
            }
        }
        return nil
    }
}
