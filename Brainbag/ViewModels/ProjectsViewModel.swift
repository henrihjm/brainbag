import Foundation
import Observation
import BrainbagCore

/// The project list: first fetch on appear, pull-to-refresh after that.
/// A retryable refresh failure keeps the fetched list visible and raises the
/// offline banner instead of pretending the data is current.
@MainActor
@Observable
final class ProjectsViewModel {
    enum Phase: Equatable {
        case loading
        case content
        case empty
        case reauthRequired
        case failed(String)
    }

    private(set) var projects: [Project] = []
    private(set) var phase: Phase = .loading
    private(set) var isStale = false

    private let client: any BasicMemoryClient

    init(client: any BasicMemoryClient) {
        self.client = client
    }

    func load() async {
        if projects.isEmpty { phase = .loading }
        await fetch()
    }

    func refresh() async {
        await fetch()
    }

    private func fetch() async {
        do {
            let loaded = try await client.projects()
            projects = loaded
            phase = loaded.isEmpty ? .empty : .content
            isStale = false
        } catch {
            handleError(error)
        }
    }

    /// A retryable failure with fetched content degrades to the offline
    /// banner; everything else replaces the screen with an error state.
    private func handleError(_ error: Error) {
        switch error {
        case is CancellationError:
            return
        case let clientError as ClientError:
            if case .unauthorized = clientError {
                phase = .reauthRequired
            } else if !projects.isEmpty && clientError.isRetryable {
                isStale = true
            } else {
                phase = .failed(ClientMessage.describe(clientError))
            }
        default:
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }
}
