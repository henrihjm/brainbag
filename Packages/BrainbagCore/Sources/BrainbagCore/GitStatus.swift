// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

/// Read-only observation of the store's git state.
///
/// The parser is pure; the executor is a thin `Process` shim that feeds it.
/// The app never commits or pushes — sync stays the user's action, exactly as
/// it works from a terminal today.
public struct GitStatus: Equatable, Sendable {
    public enum State: Equatable, Sendable {
        /// `git status` failed — the folder is not a git repository.
        case notAGitRepository
        /// On a branch, tracking upstream, nothing to report.
        case current(branch: String)
        /// Uncommitted changes, no upstream divergence.
        case dirty(branch: String, uncommitted: Int)
        /// Diverged from upstream (possibly with uncommitted changes too).
        case aheadBehind(branch: String, ahead: Int, behind: Int, uncommitted: Int)
        /// No upstream configured — or it was deleted (`[gone]`).
        case noUpstream(branch: String, uncommitted: Int)
    }

    /// Parses `git status --porcelain -b` output.
    ///
    /// An empty string stands in for a failed command (executor contract:
    /// git exiting non-zero feeds `parse("")`), which is exactly the
    /// not-a-repository case.
    public static func parse(_ porcelainOutput: String) -> State {
        let lines = porcelainOutput
            .split(separator: "\n", omittingEmptySubsequences: true)
            .map(String.init)
        guard let headerLine = lines.first, headerLine.hasPrefix("## ") else {
            return .notAGitRepository
        }

        let header = String(headerLine.dropFirst(3))
        let uncommitted = lines.dropFirst().count

        // Special headers that carry no tracking information.
        if header.hasPrefix("No commits yet on ") {
            return .noUpstream(
                branch: String(header.dropFirst("No commits yet on ".count)),
                uncommitted: uncommitted
            )
        }
        if header.hasPrefix("HEAD (no branch)") {
            return .noUpstream(branch: "HEAD", uncommitted: uncommitted)
        }

        // Split "branch...upstream [state]" — branch names may contain "/".
        let branchPart: String
        var trackingPart: String?
        if let dots = header.range(of: "...") {
            branchPart = String(header[..<dots.lowerBound])
            trackingPart = String(header[dots.upperBound...])
        } else if let space = header.firstIndex(of: " ") {
            branchPart = String(header[..<space])
            trackingPart = String(header[header.index(after: space)...])
        } else {
            branchPart = header
        }

        var hasUpstream = trackingPart != nil
        var ahead = 0
        var behind = 0
        if let tracking = trackingPart,
           let open = tracking.firstIndex(of: "["),
           let close = tracking.firstIndex(of: "]") {
            let inside = String(tracking[tracking.index(after: open)..<close])
            if inside == "gone" {
                hasUpstream = false
            } else {
                for piece in inside.split(separator: ",") {
                    let bits = piece.split(separator: " ")
                    if bits.count == 2, let count = Int(bits[1]) {
                        if bits[0] == "ahead" { ahead = count }
                        if bits[0] == "behind" { behind = count }
                    }
                }
            }
        }

        if !hasUpstream {
            return .noUpstream(branch: branchPart, uncommitted: uncommitted)
        }
        if ahead > 0 || behind > 0 {
            return .aheadBehind(
                branch: branchPart,
                ahead: ahead,
                behind: behind,
                uncommitted: uncommitted
            )
        }
        return uncommitted > 0
            ? .dirty(branch: branchPart, uncommitted: uncommitted)
            : .current(branch: branchPart)
    }
}

#if !os(iOS)
/// Runs the porcelain command. Kept out of the pure parser and compiled only
/// where processes can spawn — this package also builds for iOS, where
/// spawning is not possible, so the iOS release branch stays green.
public enum GitStatusCommand {
    /// Output of `git status --porcelain -b` in `directory`, or `nil` when
    /// git exits non-zero (the not-a-repository case). Feed the result into
    /// `GitStatus.parse(output ?? "")`.
    public static func porcelainStatus(in directory: URL) -> String? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["status", "--porcelain", "-b"]
        process.currentDirectoryURL = directory

        let stdout = Pipe()
        process.standardOutput = stdout
        process.standardError = FileHandle.nullDevice

        do {
            try process.run()
        } catch {
            return nil
        }
        let data = stdout.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// Observes the git state of `directory` in one call.
    public static func state(in directory: URL) -> GitStatus.State {
        GitStatus.parse(porcelainStatus(in: directory) ?? "")
    }
}
#endif
