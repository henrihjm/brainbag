import Foundation
import Combine
import BrainbagCore

/// UserDefaults keys shared between `StoreMonitor` and `SettingsView`.
enum SettingsKeys {
    /// Override for the store root; empty means the default `~/basic-memory`.
    static let storePath = "storePath"
    /// Launch-at-login preference, applied via SMAppService.
    static let launchAtLogin = "launchAtLogin"
}

/// Everything the menu panel renders, recomputed fresh from disk.
///
/// Nothing here survives a relaunch — values are re-read from the store on
/// every refresh (spec: nothing is cached across processes).
struct PanelSnapshot: Equatable {
    var storeURL: URL
    var storeExists = false
    var stats: StoreStats?
    var gitState: GitStatus.State?

    static func initial(storeURL: URL) -> PanelSnapshot {
        PanelSnapshot(storeURL: storeURL)
    }
}

/// App-side glue between the store on disk and the menu panel.
///
/// Refresh triggers (the spec's StoreMonitor contract):
/// - FSEvents on the store folder — debounced, with the git re-read throttled
/// - every menu-panel open — forces a fully fresh read, git included
/// - store-location changes from Settings — rebind the watcher
@MainActor
final class StoreMonitor: ObservableObject {
    @Published private(set) var snapshot: PanelSnapshot

    /// Coalesces event bursts (one git operation touches many files at once).
    private let eventDebounce: Duration
    /// Minimum spacing between `git status` runs outside forced (open) reads.
    private let gitThrottle: TimeInterval

    private var watcher: StoreEventWatcher?
    private var refreshTask: Task<Void, Never>?
    private var lastGitRead: Date?

    init(eventDebounce: Duration = .milliseconds(500), gitThrottle: TimeInterval = 3) {
        self.eventDebounce = eventDebounce
        self.gitThrottle = gitThrottle
        self.snapshot = .initial(storeURL: Self.currentLocation().url)
    }

    /// Starts observing the store. Idempotent; retries the bind when the
    /// store appeared after an earlier attempt found nothing to watch.
    func start() {
        guard watcher == nil else { return }
        rebindWatcher()
    }

    /// The user opened the panel — everything shown must be current now.
    func refreshOnOpen() {
        start()
        scheduleRefresh(forceGit: true)
    }

    /// Settings moved the store root.
    func storeLocationChanged() {
        watcher = nil
        rebindWatcher()
        scheduleRefresh(forceGit: true)
    }

    private static func currentLocation() -> StoreLocation {
        if let override = UserDefaults.standard.string(forKey: SettingsKeys.storePath),
           !override.isEmpty {
            return StoreLocation(url: URL(fileURLWithPath: override))
        }
        return StoreLocation()
    }

    /// FSEvents on a missing folder never fires, so the watcher only binds to
    /// an existing store; refresh-on-open re-attempts the bind until then.
    private func rebindWatcher() {
        watcher = nil
        let location = Self.currentLocation()
        guard location.exists else { return }
        watcher = StoreEventWatcher(url: location.url) { [weak self] in
            Task { @MainActor in self?.scheduleRefresh(forceGit: false) }
        }
    }

    private func scheduleRefresh(forceGit: Bool) {
        refreshTask?.cancel()
        refreshTask = Task { [weak self, eventDebounce] in
            // Sleep throw = the task was cancelled by a newer refresh — that
            // is the debounce doing its job, not a failure.
            try? await Task.sleep(for: eventDebounce)
            guard !Task.isCancelled, let self else { return }
            await self.recompute(forceGit: forceGit)
        }
    }

    private func recompute(forceGit: Bool) async {
        let location = Self.currentLocation()
        let readGit = forceGit
            || lastGitRead.map { Date().timeIntervalSince($0) >= gitThrottle } ?? true

        let read = await Task.detached(priority: .utility) {
            FreshRead.read(location: location, includeGit: readGit)
        }.value

        if read.didReadGit { lastGitRead = Date() }
        snapshot = PanelSnapshot(
            storeURL: location.url,
            storeExists: read.storeExists,
            stats: read.stats,
            // When git was throttled out, keep showing the previous reading
            // until the next read lands.
            gitState: read.gitState ?? snapshot.gitState
        )
    }
}

/// One disk pass, run off the main actor.
private struct FreshRead: Sendable {
    var storeExists: Bool
    var stats: StoreStats?
    var gitState: GitStatus.State?
    var didReadGit: Bool

    static func read(location: StoreLocation, includeGit: Bool) -> FreshRead {
        let exists = location.exists
        // A store deleted mid-scan is a race, not a failure — the panel shows
        // placeholders until the next refresh finds the store again.
        let stats = exists ? try? StoreIndex(store: location).stats() : nil
        return FreshRead(
            storeExists: exists,
            stats: stats,
            gitState: includeGit ? GitStatusCommand.state(in: location.url) : nil,
            didReadGit: includeGit
        )
    }
}

/// FSEvents glue: calls `onChange` when anything under the watched folder
/// moves. Owns one event stream for its lifetime; `stop` is idempotent.
///
/// `@unchecked Sendable` because the stream handle is guarded by `lock` —
/// start happens in init, stop may come from deinit on any thread.
final class StoreEventWatcher: @unchecked Sendable {
    private let lock = NSLock()
    private var stream: FSEventStreamRef?
    private let queue: DispatchQueue

    /// - Requirement: `url` must exist when the watcher is created.
    init(url: URL, latency: TimeInterval = 0.5, onChange: @escaping @Sendable () -> Void) {
        queue = DispatchQueue(label: "ai.brainbag.menubar.store-events", target: .global(qos: .utility))

        var context = FSEventStreamContext(
            version: 0, info: nil, retain: nil, release: nil, copyDescription: nil
        )
        // The stream copies the block; every batch of events fires it on
        // `queue`. We ignore the payload — any change means "re-read the store".
        let stream = FSEventStreamCreateWithBlock(
            nil,
            &context,
            latency,
            [url.path] as CFArray,
            FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            { _, _, _, _, _, _ in onChange() },
            kFSEventStreamEventMaskAny,
            kFSEventStreamCreateFlagNone
        )

        guard let stream else { return }
        FSEventStreamSetDispatchQueue(stream, queue)
        if FSEventStreamStart(stream) {
            lock.lock()
            self.stream = stream
            lock.unlock()
        } else {
            FSEventStreamInvalidate(stream)
            FSEventStreamRelease(stream)
        }
    }

    /// Stops and releases the stream. Safe to call twice.
    func stop() {
        lock.lock()
        defer { lock.unlock() }
        guard let stream else { return }
        FSEventStreamStop(stream)
        FSEventStreamInvalidate(stream)
        FSEventStreamRelease(stream)
        self.stream = nil
    }

    deinit { stop() }
}
