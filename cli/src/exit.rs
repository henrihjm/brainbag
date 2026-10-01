// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! The binary's exit-code contract.
//!
//! Spec: 0 = clean/success, 1 = findings reported at or above the threshold,
//! 2 = usage, IO, or tool error — including a store that claims a format
//! version newer than this binary.

/// Exit codes for the `brainbag` binary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitCode {
    /// 0 — the command succeeded: clean store, migration applied, or nothing to do.
    Success,
    /// 1 — the command reported findings at or above the `--error-on` threshold.
    /// Not produced by the scaffold stubs; the lint rule catalog lands in a
    /// later subtask.
    #[allow(dead_code)]
    Findings,
    /// 2 — usage, IO, or tool error.
    ToolError,
}

impl From<ExitCode> for std::process::ExitCode {
    fn from(code: ExitCode) -> Self {
        match code {
            ExitCode::Success => Self::from(0),
            ExitCode::Findings => Self::from(1),
            ExitCode::ToolError => Self::from(2),
        }
    }
}
