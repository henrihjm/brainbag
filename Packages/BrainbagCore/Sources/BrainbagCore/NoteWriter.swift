// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

/// Writes captured notes into the store atomically, never overwriting.
///
/// AGENTS.md hygiene: the store is the user's — the companion appends new
/// notes and never restructures or rewrites existing ones. A slug collision
/// becomes `slug-2.md`, `slug-3.md`, … instead of touching the existing file.
public struct NoteWriter: Sendable {
    /// Store root notes are written into.
    public let store: StoreLocation

    public init(store: StoreLocation) {
        self.store = store
    }

    /// Writes `note` and returns the URL it landed at. The store directory is
    /// created if missing (Settings may point at a fresh folder); the write
    /// itself is atomic — temp file, then rename.
    public func write(_ note: CapturedNote) throws -> URL {
        try FileManager.default.createDirectory(
            at: store.url,
            withIntermediateDirectories: true
        )

        var candidate = note.slug
        var suffix = 1
        while fileExists(candidate) {
            suffix += 1
            candidate = "\(note.slug)-\(suffix)"
        }

        let url = store.url.appendingPathComponent("\(candidate).md")
        try Data(note.markdown.utf8).write(to: url, options: .atomic)
        return url
    }

    private func fileExists(_ slug: String) -> Bool {
        FileManager.default.fileExists(
            atPath: store.url.appendingPathComponent("\(slug).md").path
        )
    }
}
