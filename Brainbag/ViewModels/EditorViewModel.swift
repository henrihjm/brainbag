import Foundation
import Observation
import BrainbagCore

/// The Editor: creates a note or edits an existing one. Save is disabled
/// while the title is empty, and a failed save keeps the typed draft in
/// place — text is never lost to a failed POST.
@MainActor
@Observable
final class EditorViewModel {
    enum Phase: Equatable {
        case editing
        case saving
        case saved
        case failed(String)
    }

    var title: String
    var content: String

    private(set) var phase: Phase = .editing
    private(set) var savedNote: Note?

    let isNew: Bool

    private let target: EditorTarget
    private let client: any BasicMemoryClient

    init(target: EditorTarget, client: any BasicMemoryClient) {
        self.target = target
        self.client = client
        switch target {
        case .create:
            title = ""
            content = ""
            isNew = true
        case .edit(let note, _):
            title = note.title
            content = note.content ?? ""
            isNew = false
        }
    }

    var canSave: Bool {
        !trimmedTitle.isEmpty
    }

    var isSaveFailed: Bool {
        if case .failed = phase { return true }
        return false
    }

    var failureMessage: String? {
        if case .failed(let message) = phase { return message }
        return nil
    }

    /// Clears the failure so the user can keep editing; the draft is untouched.
    func clearFailure() {
        if case .failed = phase { phase = .editing }
    }

    func save() async {
        guard canSave, phase != .saving else { return }
        phase = .saving
        let draft = NoteDraft(title: trimmedTitle, content: content)
        do {
            let saved: Note
            switch target {
            case .create(let project):
                saved = try await client.createNote(draft, in: project.id)
            case .edit(let note, let projectID):
                saved = try await client.updateNote(id: note.id, draft, in: projectID)
            }
            savedNote = saved
            phase = .saved
        } catch is CancellationError {
            phase = .editing
        } catch let error as ClientError {
            // The draft (title and content) stays exactly as typed.
            phase = .failed(ClientMessage.describe(error))
        } catch {
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }

    private var trimmedTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
}
