import Foundation
import Observation
import BrainbagCore

/// One project's note list: the first page on appear, further pages as the
/// list scrolls, swipe-to-delete behind a confirmation dialog that names the
/// note. A failed save or delete never removes or rewrites the user's data.
@MainActor
@Observable
final class NotesListViewModel {
    enum Phase: Equatable {
        case loading
        case content
        case empty
        case reauthRequired
        case failed(String)
    }

    private(set) var notes: [NoteSummary] = []
    private(set) var phase: Phase = .loading
    private(set) var isStale = false
    private(set) var isLoadingMore = false
    private(set) var hasMore = false
    private(set) var deletionError: String?

    /// The note awaiting its confirmation dialog; the view sets it from the
    /// swipe action and the dialog either confirms or clears it.
    var pendingDeletion: NoteSummary?

    private let projectID: String
    private let client: any BasicMemoryClient
    private var currentPage = 1

    init(projectID: String, client: any BasicMemoryClient) {
        self.projectID = projectID
        self.client = client
    }

    func load() async {
        if notes.isEmpty { phase = .loading }
        await fetchFirstPage()
    }

    func refresh() async {
        await fetchFirstPage()
    }

    /// Loads the next page when the list reaches its last row.
    func loadMoreIfNeeded(for note: NoteSummary) async {
        guard phase == .content, hasMore, !isLoadingMore, note.id == notes.last?.id else {
            return
        }
        isLoadingMore = true
        defer { isLoadingMore = false }
        do {
            let page = try await client.notes(in: projectID, page: currentPage + 1)
            notes.append(contentsOf: page.notes)
            currentPage = page.page
            hasMore = page.hasMore
        } catch {
            // The loaded pages stay; the banner invites a pull-to-refresh.
            handleError(error, keepsContent: true)
        }
    }

    /// The confirmed deletion: removes the pending note from the store, then
    /// from the list. Failure keeps the row and surfaces the reason.
    func confirmDeletion() async {
        guard let target = pendingDeletion else { return }
        pendingDeletion = nil
        do {
            try await client.deleteNote(id: target.id, in: projectID)
            notes.removeAll { $0.id == target.id }
            if notes.isEmpty { phase = .empty }
        } catch is CancellationError {
            return
        } catch let error as ClientError {
            deletionError = ClientMessage.describe(error)
        } catch {
            deletionError = "Unexpected error: \(error.localizedDescription)"
        }
    }

    func dismissDeletionError() {
        deletionError = nil
    }

    private func fetchFirstPage() async {
        do {
            let page = try await client.notes(in: projectID, page: 1)
            notes = page.notes
            currentPage = page.page
            hasMore = page.hasMore
            phase = page.notes.isEmpty ? .empty : .content
            isStale = false
        } catch {
            handleError(error, keepsContent: !notes.isEmpty)
        }
    }

    private func handleError(_ error: Error, keepsContent: Bool) {
        switch error {
        case is CancellationError:
            return
        case let clientError as ClientError:
            if case .unauthorized = clientError {
                phase = .reauthRequired
            } else if keepsContent && clientError.isRetryable {
                isStale = true
            } else {
                phase = .failed(ClientMessage.describe(clientError))
            }
        default:
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }
}
