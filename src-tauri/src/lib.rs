// Scaffold core: the vault engine (frontmatter round-trip, search, watcher,
// MCP detection) lands in later PRs. The greet command exists so the IPC
// contract and the test pipeline have something real to exercise.

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {name}! You've been greeted from Rust.")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet])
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
