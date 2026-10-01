// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Prevents an additional console window on Windows in release builds. Not used
// on macOS, but keeps the scaffold honest if Windows packaging is revisited.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    brainbag_lib::run()
}
