import SwiftUI
import Observation
import BrainbagCore

/// One project's notes: paginated newest-first, swipe-to-delete behind a
/// confirmation dialog that names the note, plus a new-note action.
struct NotesScreen: View {
    @Environment(AppModel.self) private var appModel
    @State private var viewModel: NotesListViewModel
    @State private var showsEditor = false

    private let project: Project

    init(project: Project, client: any BasicMemoryClient) {
        self.project = project
        _viewModel = State(initialValue: NotesListViewModel(projectID: project.id, client: client))
    }

    var body: some View {
        Group {
            switch viewModel.phase {
            case .loading:
                ProgressView()
            case .content:
                notesList
            case .empty:
                List {
                    EmptyNotesStateView { showsEditor = true }
                        .listRowBackground(Color.clear)
                }
            case .reauthRequired:
                ReauthStateView { appModel.path.append(.settings) }
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await viewModel.refresh() }
                }
            }
        }
        .navigationTitle(project.displayName ?? project.name)
        .navigationBarTitleDisplayMode(.inline)
        .task { await viewModel.load() }
        .refreshable { await viewModel.refresh() }
        .safeAreaInset(edge: .top) {
            if viewModel.isStale {
                OfflineBanner()
            }
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    showsEditor = true
                } label: {
                    Image(systemName: "plus")
                }
            }
        }
        .sheet(isPresented: $showsEditor) {
            EditorScreen(target: .create(project), client: appModel.makeClient())
        }
        .onChange(of: showsEditor) { _, isShown in
            // A saved new note lands at the top of the newest-first list.
            if !isShown {
                Task { await viewModel.refresh() }
            }
        }
        .confirmationDialog(
            deletionTitle,
            isPresented: Binding(
                get: { viewModel.pendingDeletion != nil },
                set: { if !$0 { viewModel.pendingDeletion = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Delete Note", role: .destructive) {
                Task { await viewModel.confirmDeletion() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("'\(viewModel.pendingDeletion?.title ?? "")' is removed from your store. If your desktop syncs the store with git, you can recover the file there.")
        }
        .alert(
            "Couldn't delete note",
            isPresented: Binding(
                get: { viewModel.deletionError != nil },
                set: { if !$0 { viewModel.dismissDeletionError() } }
            )
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(viewModel.deletionError ?? "")
        }
    }

    private var deletionTitle: String {
        "Delete '\(viewModel.pendingDeletion?.title ?? "")'?"
    }

    private var notesList: some View {
        List {
            ForEach(viewModel.notes) { note in
                NavigationLink(value: Route.reader(note, projectID: project.id)) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(note.title)
                        if let updated = note.updatedAt {
                            Text(updated.formatted(date: .abbreviated, time: .omitted))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .onAppear {
                    Task { await viewModel.loadMoreIfNeeded(for: note) }
                }
                .swipeActions(edge: .trailing) {
                    Button(role: .destructive) {
                        viewModel.pendingDeletion = note
                    } label: {
                        Label("Delete", systemImage: "trash")
                    }
                }
            }
        }
    }
}
