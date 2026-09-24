import Foundation
import XCTest

@testable import BrainbagCore

/// Loads the captured-shape JSON fixtures from the test bundle.
enum Fixtures {
    static func data(_ name: String) -> Data {
        // Package.swift declares the Fixtures directory as test-target
        // resources, so SwiftPM synthesizes `Bundle.module` and copies the
        // files into a generated resource bundle — one the `.xctest` bundle
        // reached via `Bundle(for:)` does not contain.
        let url = Bundle.module.url(
            forResource: name,
            withExtension: "json",
            subdirectory: "Fixtures"
        ) ?? Bundle.module.url(forResource: name, withExtension: "json")
        guard let url else {
            fatalError("Missing fixture: \(name).json in \(Bundle.module.bundlePath)")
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

    /// Extracts a captured request's payload for body assertions.
    ///
    /// A URLSession routed through a URLProtocol hands the protocol the
    /// request with its payload exposed as `httpBodyStream` — `httpBody` is
    /// nil by then — so tests assert on the drained stream.
    static func body(of request: URLRequest) throws -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else {
            throw BodyUnavailable()
        }
        stream.open()
        defer { stream.close() }
        var payload = Data()
        let bufferSize = 4096
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
        defer { buffer.deallocate() }
        while stream.hasBytesAvailable {
            let read = stream.read(buffer, maxLength: bufferSize)
            guard read > 0 else { break }
            payload.append(buffer, count: read)
        }
        return payload
    }

    /// Thrown when the captured request carries no payload at all; its
    /// description is the failure message XCTest reports.
    private struct BodyUnavailable: Error, CustomStringConvertible {
        var description: String {
            "Captured request has no body: httpBody is nil and httpBodyStream is missing"
        }
    }
}
