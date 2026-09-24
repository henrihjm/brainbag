import XCTest
@testable import Brainbag
import BrainbagCore

/// Project and note list states from the spec's consequential-state table:
/// offline banner, re-key state, empty state, pagination, and the confirmed
/// swipe-to-delete flow.
@MainActor
final class ListViewModelTests: XCTestCase {
    // MARK: Projects

    func test_projects_emptyResult_showsEmptyState() async {
        let viewModel = ProjectsViewModel(client: MockBasicMemoryClient())
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .empty)
    }

    func test_projects_loaded_showsContent() async {
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .success([Sample.project(), Sample.project(name: "work")])
        let viewModel = ProjectsViewModel(client: mock)
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .content)
        XCTAssertEqual(viewModel.projects.count, 2)
        XCTAssertFalse(viewModel.isStale)
    }

    func test_projects_firstFetchFailure_showsScreenError() async {
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .failure(ClientError.network)
        let viewModel = ProjectsViewModel(client: mock)
        await viewModel.load()
        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertFalse(viewModel.isStale)
    }

    func test_projects_refreshFailure_keepsContentAndRaisesOfflineBanner() async {
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .success([Sample.project()])
        let viewModel = ProjectsViewModel(client: mock)
        await viewModel.load()

        mock.projectsOutcome = .failure(ClientError.network)
        await viewModel.refresh()

        XCTAssertEqual(viewModel.phase, .content, "fetched content stays visible")
        XCTAssertTrue(viewModel.isStale, "a retryable refresh failure raises the offline banner")
        XCTAssertEqual(viewModel.projects.count, 1, "cached rows are not dropped")
    }

    func test_projects_401_showsRekeyState() async {
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .failure(ClientError.unauthorized)
        let viewModel = ProjectsViewModel(client: mock)
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .reauthRequired)
    }

    // MARK: Notes list

    private func mockWithPages() -> MockBasicMemoryClient {
        let mock = MockBasicMemoryClient()
        mock.notesOutcome = .success(NotePage(
            notes: [
                Sample.noteSummary(id: "n1", title: "First", updatedAt: Date(timeIntervalSince1970: 10)),
                Sample.noteSummary(id: "n2", title: "Second", updatedAt: Date(timeIntervalSince1970: 5)),
            ],
            page: 1, pageSize: 2, total: 3, hasMore: true
        ))
        return mock
    }

    func test_notes_firstPage_loadsAndSetsContent() async {
        let viewModel = NotesListViewModel(projectID: "p1", client: mockWithPages())
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .content)
        XCTAssertEqual(viewModel.notes.count, 2)
        XCTAssertTrue(viewModel.hasMore)
    }

    func test_notes_emptyProject_showsEmptyState() async {
        let mock = MockBasicMemoryClient()
        mock.notesOutcome = .success(NotePage(notes: [], page: 1, pageSize: 50, total: 0, hasMore: false))
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .empty)
    }

    func test_notes_lastRowAppearing_loadsNextPage() async {
        let mock = mockWithPages()
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()

        mock.notesOutcome = .success(NotePage(
            notes: [Sample.noteSummary(id: "n3", title: "Third", updatedAt: Date(timeIntervalSince1970: 1))],
            page: 2, pageSize: 2, total: 3, hasMore: false
        ))
        await viewModel.loadMoreIfNeeded(for: viewModel.notes[1])

        XCTAssertEqual(viewModel.notes.count, 3)
        XCTAssertFalse(viewModel.hasMore)
        XCTAssertEqual(mock.notesCallCount, 2)
    }

    func test_notes_nonLastRowAppearing_doesNotLoadNextPage() async {
        let mock = mockWithPages()
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()

        await viewModel.loadMoreIfNeeded(for: viewModel.notes[0])

        XCTAssertEqual(mock.notesCallCount, 1, "pagination triggers only from the last row")
        XCTAssertEqual(viewModel.notes.count, 2)
    }

    func test_notes_confirmedDeletion_removesNoteFromList() async {
        let mock = mockWithPages()
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()
        viewModel.pendingDeletion = viewModel.notes[0]

        await viewModel.confirmDeletion()

        XCTAssertEqual(mock.deletedIDs, ["n1"])
        XCTAssertEqual(viewModel.notes.count, 1)
        XCTAssertEqual(viewModel.phase, .content)
        XCTAssertNil(viewModel.pendingDeletion, "the dialog is consumed after confirming")
    }

    func test_notes_deletingLastNote_showsEmptyState() async {
        let mock = MockBasicMemoryClient()
        mock.notesOutcome = .success(NotePage(
            notes: [Sample.noteSummary(id: "only", title: "Only")],
            page: 1, pageSize: 50, total: 1, hasMore: false
        ))
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()
        viewModel.pendingDeletion = viewModel.notes[0]

        await viewModel.confirmDeletion()

        XCTAssertEqual(viewModel.phase, .empty)
    }

    func test_notes_failedDeletion_keepsRowAndSurfacesMessage() async {
        let mock = mockWithPages()
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()
        viewModel.pendingDeletion = viewModel.notes[0]
        mock.deleteOutcome = .failure(ClientError.serverError(status: 500, detail: nil))

        await viewModel.confirmDeletion()

        XCTAssertEqual(viewModel.notes.count, 1, "a failed delete never removes the row")
        XCTAssertNotNil(viewModel.deletionError)
    }

    func test_notes_refreshFailure_keepsContentAndRaisesOfflineBanner() async {
        let mock = mockWithPages()
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()

        mock.notesOutcome = .failure(ClientError.network)
        await viewModel.refresh()

        XCTAssertEqual(viewModel.phase, .content)
        XCTAssertTrue(viewModel.isStale)
        XCTAssertEqual(viewModel.notes.count, 2)
    }

    func test_notes_401_showsRekeyState() async {
        let mock = MockBasicMemoryClient()
        mock.notesOutcome = .failure(ClientError.unauthorized)
        let viewModel = NotesListViewModel(projectID: "p1", client: mock)
        await viewModel.load()
        XCTAssertEqual(viewModel.phase, .reauthRequired)
    }
}
