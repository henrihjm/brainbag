// Scaffold core: the greet command stays so the UI scaffold's IPC contract
// keeps working. The vault engine lands module by module: the frontmatter
// engine, CRUD, full-text search, and the watcher are in; MCP detection
// lands in a later PR.

mod commands;
pub mod frontmatter;
mod search;
mod vault;
pub mod watcher;

use std::sync::Arc;

use tauri::{Emitter, Manager};

use vault::Vault;
use watcher::EventLog;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {name}! You've been greeted from Rust.")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Vault::new(Vault::default_root()))
        .manage(Arc::new(EventLog::new(watcher::DEFAULT_LOG_CAPACITY)))
        .setup(|app| {
            // The watcher and the event log are app-lifetime state: the
            // feed's rows record events and get pushed to the UI as Tauri
            // events from the same callback, so neither can miss one.
            let log = Arc::clone(app.state::<Arc<EventLog>>().inner());
            let handle = app.handle().clone();
            match watcher::start_watching(Vault::default_root(), move |event| {
                log.record(event.clone());
                if let Err(err) = handle.emit("vault-changed", event) {
                    eprintln!("failed to emit vault-changed event: {err}");
                }
            }) {
                Ok(watcher) => {
                    app.manage(watcher);
                }
                // No vault (or an unwatchable root): the app still works —
                // the UI shows its no-vault state — there is just no feed.
                Err(err) => eprintln!("vault watcher not started: {err}"),
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::list_notes,
            commands::read_note,
            commands::write_note,
            commands::delete_note,
            commands::search,
            commands::recent_events,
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
