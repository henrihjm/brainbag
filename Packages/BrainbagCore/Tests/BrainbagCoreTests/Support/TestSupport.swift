import Foundation
import XCTest

@testable import BrainbagCore

/// Loads the captured-shape JSON fixtures from the test bundle.
enum Fixtures {
    static func data(_ name: String) -> Data {
        let bundle = Bundle(for: BundleToken.self)
        let url = bundle.url(
            forResource: name,
            withExtension: "json",
            subdirectory: "Fixtures"
        ) ?? bundle.url(forResource: name, withExtension: "json")
        guard let url else {
            fatalError("Missing fixture: \(name).json")
        }
        do {
            return try Data(contentsOf: url)
        } catch {
            fatalError("Unreadable fixture \(name).json: \(error)")
        }
    }

    static func decode<T: Decodable>(_ type: T.Type, _ name: String) throws -> T {
        try APIDecoding.decoder().decode(type, from: data(name))
    }
}

private final class BundleToken {}

/// Client factory: the fixture corpus doubles as the second base-URL
/// configuration the spec's self-hosted criterion demands — the same suite
/// runs against a self-hosted-shaped endpoint with no code change.
enum ClientFactory {
    /// Base URL standing in for a self-hosted server on a nonstandard port.
    static let selfHostedBaseURL = URL(string: "https://memory.local.example:8000")!

    static func cloudClient() -> URLSessionBasicMemoryClient {
        URLSessionBasicMemoryClient(
            configuration: AppConfiguration(credential: "stub-credential-for-tests"),
            session: makeStubbedSession()
        )
    }

    static func selfHostedClient() -> URLSessionBasicMemoryClient {
        URLSessionBasicMemoryClient(
            configuration: AppConfiguration(
                baseURL: selfHostedBaseURL,
                credential: nil
            ),
            session: makeStubbedSession()
        )
    }
}

/// Shared assertion helpers.
enum Assert {
    /// Fails the test unless the last captured request carries no auth header.
    static func noAuthorizationHeader(
        _ request: URLRequest,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        XCTAssertNil(
            request.value(forHTTPHeaderField: "Authorization"),
            "Credential leaked into Authorization header",
            file: file,
            line: line
        )
    }
}
