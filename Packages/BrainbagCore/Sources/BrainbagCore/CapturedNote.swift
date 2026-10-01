// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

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
