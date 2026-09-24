// Scaffold core: the greet command stays so the UI scaffold's IPC contract
// keeps working. The vault engine lands module by module: the frontmatter
// engine + CRUD in this PR, search, watcher, and MCP detection in later PRs.

pub mod frontmatter;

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
