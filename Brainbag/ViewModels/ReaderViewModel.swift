import Foundation
import Observation
import BrainbagCore

/// The Reader: loads one note's full content for Markdown rendering and the
/// share action. Reloads after the Editor sheet saves an edit.
@MainActor
@Observable
final class ReaderViewModel {
    enum Phase: Equatable {
        case loading
        case loaded
        case reauthRequired
        case failed(String)
    }

    private(set) var note: Note?
    private(set) var phase: Phase = .loading

    /// The raw Markdown the share action hands off — the note's own text.
    var shareText: String {
        note?.content ?? ""
    }

    private let noteID: String
    private let projectID: String
    private let client: any BasicMemoryClient

    init(noteID: String, projectID: String, client: any BasicMemoryClient) {
        self.noteID = noteID
        self.projectID = projectID
        self.client = client
    }

    func load() async {
        // Re-fetching over existing content keeps the note visible instead of
        // flashing a spinner on every return from the Editor.
        if note == nil { phase = .loading }
        do {
            note = try await client.note(id: noteID, in: projectID)
            phase = .loaded
        } catch {
            applyError(error)
        }
    }

    private func applyError(_ error: Error) {
        switch error {
        case is CancellationError:
            return
        case let clientError as ClientError:
            if case .unauthorized = clientError {
                phase = .reauthRequired
            } else {
                phase = .failed(ClientMessage.describe(clientError))
            }
        default:
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }
}
