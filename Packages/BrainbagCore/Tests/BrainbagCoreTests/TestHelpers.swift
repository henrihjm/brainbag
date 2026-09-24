// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

/// Shared helpers for temp-dir fixtures — each test gets a fresh unique
/// directory, so tests never share state.
enum TestDir {
    static func make() throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("brainbag-core-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    /// Writes `content` to `url`, optionally stamping an exact modification
    /// date so recency fixtures are deterministic.
    static func write(_ content: String, to url: URL, modified: Date? = nil) throws {
        try Data(content.utf8).write(to: url)
        if let modified {
            try FileManager.default.setAttributes(
                [.modificationDate: modified],
                ofItemAtPath: url.path
            )
        }
    }
}
