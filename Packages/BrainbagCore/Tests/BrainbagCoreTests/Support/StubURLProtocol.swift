import Foundation
import XCTest

@testable import BrainbagCore

/// Intercepts every request the client makes — no test ever touches the
/// network. Each test enqueues one or more `(response, data)` answers that
/// are popped in request order.
final class StubURLProtocol: URLProtocol {
    struct Stub {
        let statusCode: Int
        let data: Data

        init(statusCode: Int, _ fixture: String) {
            self.statusCode = statusCode
            self.data = Fixtures.data(fixture)
        }

        init(statusCode: Int, data: Data) {
            self.statusCode = statusCode
            self.data = data
        }
    }

    static var stubs: [Stub] = []
    static var requests: [URLRequest] = []
    static var transportError: Error?
    private static let lock = NSLock()

    static func reset(
        stubs: [Stub] = [],
        transportError: Error? = nil
    ) {
        lock.lock()
        defer { lock.unlock() }
        self.stubs = stubs
        self.transportError = transportError
        self.requests = []
    }

    static var lastRequest: URLRequest? {
        lock.lock()
        defer { lock.unlock() }
        return requests.last
    }

    // MARK: - URLProtocol

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.lock.lock()
        Self.requests.append(request)
        let transportError = Self.transportError
        let stub = Self.stubs.isEmpty ? nil : Self.stubs.removeFirst()
        Self.lock.unlock()

        if let transportError {
            client?.urlProtocol(self, didFailWithError: transportError)
            return
        }

        guard let stub else {
            client?.urlProtocol(
                self,
                didFailWithError: MissingStubError()
            )
            return
        }

        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: stub.statusCode,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: stub.data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

/// Fired when a request arrives with no stub queued — a test bug (wrong
/// call order or an unexpected request), not a transport condition, so it
/// carries its own type rather than a fake URLError code.
private struct MissingStubError: Error, CustomStringConvertible {
    var description: String { "StubURLProtocol received a request with no stub queued" }
}

/// A session pinned to `StubURLProtocol` — the transport every client test uses.
func makeStubbedSession() -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubURLProtocol.self]
    return URLSession(configuration: configuration)
}
