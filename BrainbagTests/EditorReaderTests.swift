import XCTest
@testable import Brainbag
import BrainbagCore

/// Editor and Reader states from the spec's consequential-state table:
/// save gating on an empty title, draft retention on a failed save, the
/// 401 re-key state, and reload-after-edit.
@MainActor
final class EditorReaderTests: XCTestCase {
    // MARK: Editor

    func test_editor_emptyTitle_saveDisabled() {
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: MockBasicMemoryClient()
        )
        XCTAssertFalse(viewModel.canSave, "save stays disabled while the title is empty")
    }

    func test_editor_whitespaceTitle_saveDisabled() {
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: MockBasicMemoryClient()
        )
        viewModel.title = "   "
        XCTAssertFalse(viewModel.canSave, "a whitespace-only title is still empty")
    }

    func test_editor_titledDraft_saveEnabled() {
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: MockBasicMemoryClient()
        )
        viewModel.title = "Roadmap"
        XCTAssertTrue(viewModel.canSave)
    }

    func test_editor_create_sendsTitleAndContentToClient() async throws {
        let mock = MockBasicMemoryClient()
        mock.createOutcome = .success(Sample.note(id: "created-1", title: "Roadmap", content: "hello"))
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: mock
        )
        viewModel.title = "Roadmap"
        viewModel.content = "hello world"

        await viewModel.save()

        XCTAssertEqual(viewModel.phase, .saved)
        XCTAssertEqual(mock.createdDrafts.first?.title, "Roadmap")
        XCTAssertEqual(mock.createdDrafts.first?.content, "hello world")
        XCTAssertEqual(viewModel.savedNote?.id, "created-1")
    }

    func test_editor_failedSave_retainsDraftAndSurfacesReason() async {
        let mock = MockBasicMemoryClient()
        mock.createOutcome = .failure(ClientError.network)
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: mock
        )
        viewModel.title = "Roadmap"
        viewModel.content = "typed content that must survive"

        await viewModel.save()

        XCTAssertTrue(viewModel.isSaveFailed)
        XCTAssertNotNil(viewModel.failureMessage)
        XCTAssertEqual(viewModel.title, "Roadmap", "the draft is never lost to a failed save")
        XCTAssertEqual(viewModel.content, "typed content that must survive")
        XCTAssertEqual(mock.createdDrafts.count, 1)
    }

    func test_editor_retryAfterFailedSave_succeeds() async {
        let mock = MockBasicMemoryClient()
        mock.createOutcome = .failure(ClientError.network)
        let viewModel = EditorViewModel(
            target: .create(Sample.project()),
            client: mock
        )
        viewModel.title = "Roadmap"
        await viewModel.save()
        XCTAssertTrue(viewModel.isSaveFailed)

        viewModel.clearFailure()
        mock.createOutcome = .success(Sample.note(id: "created-2", title: "Roadmap", content: ""))
        await viewModel.save()

        XCTAssertEqual(viewModel.phase, .saved)
        XCTAssertEqual(mock.createdDrafts.count, 2)
        XCTAssertEqual(viewModel.savedNote?.id, "created-2")
    }

    func test_editor_edit_prefillsNoteAndUpdatesExisting() async throws {
        let original = Sample.note(id: "note-9", title: "Old title", content: "old body")
        let mock = MockBasicMemoryClient()
        mock.updateOutcome = .success(Sample.note(id: "note-9", title: "New title", content: "old body"))
        let viewModel = EditorViewModel(
            target: .edit(original, projectID: "proj-knowledge"),
            client: mock
        )

        XCTAssertEqual(viewModel.title, "Old title", "editing prefills the note title")
        XCTAssertEqual(viewModel.content, "old body")
        XCTAssertFalse(viewModel.isNew)

        viewModel.title = "New title"
        await viewModel.save()

        XCTAssertEqual(mock.updates.first?.id, "note-9")
        XCTAssertEqual(mock.updates.first?.draft.title, "New title")
        XCTAssertEqual(viewModel.phase, .saved)
    }

    // MARK: Reader

    func test_reader_loadsNoteAndExposesShareText() async {
        let mock = MockBasicMemoryClient()
        mock.noteOutcome = .success(
            Sample.note(id: "n1", title: "Meeting notes", content: "# Heading\nBody text")
        )
        let viewModel = ReaderViewModel(noteID: "n1", projectID: "p1", client: mock)

        await viewModel.load()

        XCTAssertEqual(viewModel.phase, .loaded)
        XCTAssertEqual(viewModel.note?.title, "Meeting notes")
        XCTAssertEqual(viewModel.shareText, "# Heading\nBody text")
    }

    func test_reader_401_showsRekeyState() async {
        let mock = MockBasicMemoryClient()
        mock.noteOutcome = .failure(ClientError.unauthorized)
        let viewModel = ReaderViewModel(noteID: "n1", projectID: "p1", client: mock)

        await viewModel.load()

        XCTAssertEqual(viewModel.phase, .reauthRequired)
    }

    func test_reader_transportFailure_showsRetryableError() async {
        let mock = MockBasicMemoryClient()
        mock.noteOutcome = .failure(ClientError.network)
        let viewModel = ReaderViewModel(noteID: "n1", projectID: "p1", client: mock)

        await viewModel.load()

        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
    }

    func test_reader_reloadAfterEdit_showsUpdatedContent() async {
        let mock = MockBasicMemoryClient()
        mock.noteOutcome = .success(Sample.note(id: "n1", title: "T", content: "version A"))
        let viewModel = ReaderViewModel(noteID: "n1", projectID: "p1", client: mock)
        await viewModel.load()

        mock.noteOutcome = .success(Sample.note(id: "n1", title: "T", content: "version B"))
        await viewModel.load()

        XCTAssertEqual(viewModel.shareText, "version B")
        XCTAssertEqual(viewModel.phase, .loaded)
    }
}
