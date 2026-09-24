import Foundation
import XCTest

@testable import BrainbagCore

/// Configuration behavior: the cloud endpoint is defined exactly once, the
/// onboarding gate follows the credential, and a self-hosted endpoint is
/// pure configuration — no code change.
final class AppConfigurationTests: XCTestCase {
    func testDefaultPointsAtCloudWithoutCredential() {
        let configuration = AppConfiguration()

        XCTAssertEqual(configuration.baseURL, AppConfiguration.cloudBaseURL)
        XCTAssertNil(configuration.credential)
        XCTAssertFalse(configuration.isConfigured)
    }

    func testIsConfiguredFollowsCredential() {
        var configuration = AppConfiguration()
        XCTAssertFalse(configuration.isConfigured)

        configuration.credential = "stub-credential"
        XCTAssertTrue(configuration.isConfigured)
    }

    func testCloudDefaultUsesDocumentedCloudEndpoint() {
        // The literal lives only in `cloudBaseURL`; assert against it.
        XCTAssertEqual(AppConfiguration.cloudBaseURL.absoluteString, "https://cloud.basicmemory.com")
    }

    func testSelfHostedEndpointNeedsNoCodeChange() {
        // The same client type accepts a custom base URL plus no credential —
        // the self-hosted-server configuration, not a code branch.
        let configuration = AppConfiguration(
            baseURL: URL(string: "https://memory.local.example:8000")!,
            credential: nil
        )

        XCTAssertNil(configuration.credential)
        XCTAssertNotEqual(configuration.baseURL, AppConfiguration.cloudBaseURL)
    }

    func testCodableRoundTripPreservesBaseURLAndCredential() throws {
        let original = AppConfiguration(
            baseURL: URL(string: "https://memory.local.example:8000")!,
            credential: "stored-credential"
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
