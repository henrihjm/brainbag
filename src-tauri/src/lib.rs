// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Scaffold core: the greet command stays so the UI scaffold's IPC contract
// keeps working. The vault engine lands module by module: the frontmatter
// engine, CRUD, and full-text search are in; the watcher and MCP detection
// land in later PRs.

mod commands;
pub mod frontmatter;
mod search;
mod vault;

use vault::Vault;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {name}! You've been greeted from Rust.")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Vault::new(Vault::default_root()))
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::list_notes,
            commands::read_note,
            commands::write_note,
            commands::delete_note,
            commands::search,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::greet;

    #[test]
    fn greets_the_calling_name() {
        assert_eq!(
            greet("Henri"),
            "Hello, Henri! You've been greeted from Rust."
        );
    }
}
