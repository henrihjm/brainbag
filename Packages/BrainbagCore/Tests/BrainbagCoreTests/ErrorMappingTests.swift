import Foundation
import XCTest

@testable import BrainbagCore

/// Status-code and transport-failure mapping into `ClientError`.
final class ErrorMappingTests: XCTestCase {
    override func setUp() {
        super.setUp()
        StubURLProtocol.reset()
    }

    func test401MapsToUnauthorized() async {
        await assertMap(
            status: 401,
            fixture: "error-detail",
            expected: .unauthorized
        )
    }

    func test403AlsoMapsToUnauthorized() async {
        await assertMap(
            status: 403,
            fixture: "error-detail",
            expected: .unauthorized
        )
    }

    func test404MapsToNotFound() async {
        await assertMap(
            status: 404,
            fixture: "error-detail",
            expected: .notFound
        )
    }

    func test422MapsToInvalidRequestWithFastAPIDetail() async {
        await assertMap(
            status: 422,
            fixture: "error-detail",
            expected: .invalidRequest(
                status: 422,
                detail: "Entity with external_id 'nope' not found"
            )
        )
    }

    func test500MapsToRetryableServerError() async {
        let error = await errorAfterMap(status: 500, fixture: "error-detail")
        guard case .serverError = error else {
            return XCTFail("Expected .serverError, got \(error)")
        }
        XCTAssertTrue(error.isRetryable)
    }

    func testTransportTimeoutMapsToRetryableNetworkError() async {
        StubURLProtocol.reset(transportError: URLError(.timedOut))

        do {
            _ = try await ClientFactory.cloudClient().projects()
            XCTFail("Expected a thrown error")
        } catch let error as ClientError {
            XCTAssertEqual(error, .network)
            XCTAssertTrue(error.isRetryable)
        } catch {
            XCTFail("Expected ClientError, got \(error)")
        }
    }

    func testUnexpected2xxPayloadMapsToDecodingError() async {
        StubURLProtocol.reset(stubs: [
            .init(statusCode: 200, data: Data(#"{"surprise": true}"#.utf8))
        ])

        do {
            _ = try await ClientFactory.cloudClient().projects()
            XCTFail("Expected a decoding error")
        } catch let error as ClientError {
            guard case .decoding = error else {
                return XCTFail("Expected .decoding, got \(error)")
            }
        } catch {
            XCTFail("Expected ClientError, got \(error)")
        }
    }

    func testRetryabilityTable() {
        XCTAssertTrue(ClientError.network.isRetryable)
        XCTAssertTrue(ClientError.serverError(status: 503, detail: nil).isRetryable)
        XCTAssertFalse(ClientError.unauthorized.isRetryable)
        XCTAssertFalse(ClientError.notFound.isRetryable)
        XCTAssertFalse(ClientError.invalidRequest(status: 422, detail: nil).isRetryable)
        XCTAssertFalse(ClientError.decoding("bad shape").isRetryable)
        XCTAssertTrue(ClientError.unauthorized.requiresReauthentication)
        XCTAssertFalse(ClientError.network.requiresReauthentication)
        XCTAssertFalse(ClientError.notFound.requiresReauthentication)
    }

    // MARK: - Helpers

    /// Runs `projects()` against a stubbed status/fixture and returns the
    /// thrown `ClientError` (or a sentinel decoding error when none was thrown).
    private func thrownError(status: Int, fixture: String) async -> Error {
        StubURLProtocol.reset(stubs: [.init(statusCode: status, fixture)])
        do {
            _ = try await ClientFactory.cloudClient().projects()
            return ClientError.decoding("no error was thrown")
        } catch {
            return error
        }
    }

    private func errorAfterMap(status: Int, fixture: String) async -> ClientError {
        let error = await thrownError(status: status, fixture: fixture)
        return (error as? ClientError) ?? .decoding("unexpected error type: \(error)")
    }

    private func assertMap(
        status: Int,
        fixture: String,
        expected: ClientError,
        file: StaticString = #filePath,
        line: UInt = #line
    ) async {
        let actual = await errorAfterMap(status: status, fixture: fixture)
        XCTAssertEqual(
            actual,
            expected,
            file: file,
            line: line
        )
    }
}
