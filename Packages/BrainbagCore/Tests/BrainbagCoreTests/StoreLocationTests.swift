// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest
@testable import BrainbagCore

final class StoreLocationTests: XCTestCase {
    func testDefaultAppendsBasicMemoryToHome() {
        let home = URL(fileURLWithPath: "/Users/tester")
        let location = StoreLocation(homeDirectory: home)

        XCTAssertEqual(location.url.path, "/Users/tester/basic-memory")
    }

    func testExistsTrueForDirectory() throws {
        let location = StoreLocation(url: try TestDir.make())

        XCTAssertTrue(location.exists)
    }

    func testExistsFalseForMissingPath() throws {
        let missing = try TestDir.make().appendingPathComponent("does-not-exist")

        XCTAssertFalse(StoreLocation(url: missing).exists)
    }

    func testExistsFalseWhenPathIsAFileNotADirectory() throws {
        let file = try TestDir.make().appendingPathComponent("store.md")
        try TestDir.write("a file, not a folder", to: file)

        XCTAssertFalse(StoreLocation(url: file).exists)
    }
}
