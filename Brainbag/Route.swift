import Foundation

/// Push destinations of the single root navigation stack. Errors that name a
/// fix in Settings push `.settings` from any screen; a saved configuration
/// resets the path at the root.
enum Route: Hashable {
    case notes(Project)
    case reader(NoteSummary, projectID: String)
    case settings
}

/// What the Editor edits: a fresh note in a project, or an existing one.
enum EditorTarget: Hashable {
    case create(Project)
    case edit(Note, projectID: String)
}
