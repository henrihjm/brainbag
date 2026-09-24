import SwiftUI
import Observation
import BrainbagCore

/// The Editor: a sheet for creating or editing a note. Save is disabled
/// while the title is empty; a failed save keeps the draft and offers retry.
struct EditorScreen: View {
    @Environment(\.dismiss) private var dismiss
    @State private var viewModel: EditorViewModel
    @FocusState private var titleFocused: Bool

    init(target: EditorTarget, client: any BasicMemoryClient) {
        _viewModel = State(initialValue: EditorViewModel(target: target, client: client))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Title") {
                    TextField("Note title", text: $viewModel.title)
                        .focused($titleFocused)
                }
                Section("Content") {
                    TextEditor(text: $viewModel.content)
                        .frame(minHeight: 240)
                }
            }
            .navigationTitle(viewModel.isNew ? "New Note" : "Edit Note")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task { await viewModel.save() }
                    }
                    .disabled(!viewModel.canSave || viewModel.phase == .saving)
                }
            }
            .onChange(of: viewModel.phase) { _, phase in
                if phase == .saved {
                    dismiss()
                }
            }
            .alert(
                "Save Failed",
                isPresented: Binding(
                    get: { viewModel.isSaveFailed },
                    set: { if !$0 { viewModel.clearFailure() } }
                )
            ) {
                Button("Retry") {
                    Task { await viewModel.save() }
                }
                Button("Keep Editing", role: .cancel) {}
            } message: {
                Text(viewModel.failureMessage ?? "")
            }
        }
        .task {
            if viewModel.isNew {
                titleFocused = true
            }
        }
    }
}
