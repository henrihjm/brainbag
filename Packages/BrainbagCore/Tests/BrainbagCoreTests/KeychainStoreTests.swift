import Foundation
import XCTest

@testable import BrainbagCore

/// `KeychainStore` contract coverage, exercised through the in-memory seam.
/// The same contract is what the Keychain-backed conformer implements on
/// Apple platforms; protected storage itself is only reachable on-device.
final class KeychainStoreTests: XCTestCase {
    private var store: InMemoryKeychainStore!

    override func setUp() {
        super.setUp()
        store = InMemoryKeychainStore()
    }

    func testLoadReturnsNilWhenNothingStored() {
        XCTAssertNil(store.load())
    }

    func testSaveThenLoadRoundTripsConfiguration() throws {
        let configuration = AppConfiguration(
            baseURL: URL(string: "https://memory.local.example:8000")!,
            credential: "stored-credential"
        )

        try store.save(configuration)

        let loaded = try XCTUnwrap(store.load())
        XCTAssertEqual(loaded, configuration)
        XCTAssertTrue(loaded.isConfigured)
    }

    func testSaveOverwritesPreviousConfiguration() throws {
        try store.save(AppConfiguration(credential: "first"))
        try store.save(
            AppConfiguration(
                baseURL: URL(string: "https://memory.local.example:8000")!,
                credential: "second"
            )
        )

        let loaded = try XCTUnwrap(store.load())
        XCTAssertEqual(loaded.credential, "second")
        XCTAssertEqual(loaded.baseURL, URL(string: "https://memory.local.example:8000")!)
    }

    func testClearRemovesStoredConfiguration() throws {
        try store.save(AppConfiguration(credential: "doomed"))

        try store.clear()

        XCTAssertNil(store.load())
        try store.clear() // idempotent
    }
}
