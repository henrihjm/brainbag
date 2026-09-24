import SwiftUI
import Observation
import BrainbagCore

/// The Reader: rendered Markdown of one note, with share and edit actions.
/// Reloading after the Editor sheet closes keeps the content current.
struct ReaderScreen: View {
    @Environment(AppModel.self) private var appModel
    @State private var viewModel: ReaderViewModel
    @State private var showsEditor = false

    private let projectID: String

    init(summary: NoteSummary, projectID: String, client: any BasicMemoryClient) {
        self.projectID = projectID
        _viewModel = State(
            initialValue: ReaderViewModel(noteID: summary.id, projectID: projectID, client: client)
        )
    }

    var body: some View {
        Group {
            switch viewModel.phase {
            case .loading:
                ProgressView()
            case .loaded:
                readerContent
            case .reauthRequired:
                ReauthStateView { appModel.path.append(.settings) }
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await viewModel.load() }
                }
            }
        }
        .navigationTitle(viewModel.note?.title ?? "Note")
        .navigationBarTitleDisplayMode(.inline)
        .task { await viewModel.load() }
        .toolbar {
            if viewModel.phase == .loaded {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Edit") { showsEditor = true }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    ShareLink(item: viewModel.shareText)
                }
            }
        }
        .sheet(isPresented: $showsEditor) {
            if let note = viewModel.note {
                EditorScreen(target: .edit(note, projectID: projectID), client: appModel.makeClient())
            }
        }
        .onChange(of: showsEditor) { _, isShown in
            if !isShown {
                Task { await viewModel.load() }
            }
        }
    }

    private var readerContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let permalink = viewModel.note?.permalink {
                    Text(permalink)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                }
                MarkdownText(markdown: viewModel.shareText)
            }
            .padding()
        }
    }
}
