// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest

@testable import BrainbagCore

final class AppConfigurationTests: XCTestCase {
    func testDefaultPointsAtCloudWithoutCredential() {
        let config = AppConfiguration()

        XCTAssertEqual(config.baseURL, AppConfiguration.cloudBaseURL)
        XCTAssertNil(config.credential)
        XCTAssertFalse(config.isConfigured)
    }

    func testIsConfiguredFollowsCredential() {
        let config = AppConfiguration(credential: "bmc_test_key")

        XCTAssertTrue(config.isConfigured)
    }

    func testCodableRoundTripPreservesBaseURLAndCredential() throws {
        let original = AppConfiguration(
            baseURL: URL(string: "https://memory.selfhosted.dev")!,
            credential: "bmc_self_hosted"
        )

        let data = try JSONEncoder().encode(original)
        let decoded = try JSONDecoder().decode(AppConfiguration.self, from: data)

        XCTAssertEqual(decoded, original)
    }

    func testNilCredentialIsOmittedFromEncodedPayload() throws {
        let data = try JSONEncoder().encode(AppConfiguration())
        let json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: data) as? [String: Any]
        )

        XCTAssertFalse(json.keys.contains("credential"))
    }
}
