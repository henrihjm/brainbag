// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

/// Resolves and validates the location of the local basic-memory store.
///
/// The store is a plain folder of Markdown (default `~/basic-memory`) that the
/// app reads and writes directly — the v1 spec's "direct file IO" decision.
/// The path is configurable so Settings can point the app at another folder.
public struct StoreLocation: Equatable, Sendable {
    /// Root directory of the Markdown store.
    public let url: URL

    /// Default store root: `basic-memory` under the given home directory.
    public init(homeDirectory: URL = URL(fileURLWithPath: NSHomeDirectory())) {
        self.url = homeDirectory.appendingPathComponent("basic-memory", isDirectory: true)
    }

    /// Explicit store root, as chosen in Settings.
    public init(url: URL) {
        self.url = url
    }

    /// `true` when the path exists and is a directory — cheap enough to call
    /// on every menu-panel refresh.
    public var exists: Bool {
        var isDirectory: ObjCBool = false
        let exists = FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory)
        return exists && isDirectory.boolValue
    }
}
