//! Read-only Basic Memory store locator.
//!
//! Resolves the registered project directories from the Basic Memory config
//! file (`config.json`) plus the canonical default store. Everything here is
//! read-only on the store — backup, restore, and recall must never write to
//! it — so this module opens files for reading only.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

/// A registered Basic Memory project directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectDir {
    pub name: String,
    pub path: PathBuf,
}

/// Resolved store locations: the config file in use and the live store dirs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoreLocations {
    pub config_path: PathBuf,
    pub project_dirs: Vec<ProjectDir>,
}

/// Resolves the store: registered project dirs from `config.json`, falling
/// back to the canonical default store when the registry is absent or empty.
///
/// Errors when the config exists but is unreadable or unparseable, or when it
/// registers project dirs that all turn out to be missing on disk — a wrong
/// registry must not silently aim a backup at the wrong tree.
pub fn locate() -> Result<StoreLocations, String> {
    locate_with(&config_path()?, std::env::var("HOME").ok().as_deref())
}

/// Env-independent core of [`locate`]; `config_path` need not exist.
fn locate_with(config_path: &Path, home: Option<&str>) -> Result<StoreLocations, String> {
    match std::fs::read_to_string(config_path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => fallback(config_path, home),
        Err(error) => Err(format!(
            "cannot read Basic Memory config {}: {error}",
            config_path.display()
        )),
        Ok(text) => {
            let registered = parse_registry(&text, home)?;
            if registered.is_empty() {
                // A registry that registers nothing: treat as no registry.
                return fallback(config_path, home);
            }
            let project_dirs = existing_dedup(registered);
            if project_dirs.is_empty() {
                return Err(format!(
                    "no registered Basic Memory project directories exist on disk (config: {})",
                    config_path.display()
                ));
            }
            Ok(StoreLocations {
                config_path: config_path.to_path_buf(),
                project_dirs,
            })
        }
    }
}

/// The no-registry answer: the canonical default store.
fn fallback(config_path: &Path, home: Option<&str>) -> Result<StoreLocations, String> {
    Ok(StoreLocations {
        config_path: config_path.to_path_buf(),
        project_dirs: vec![ProjectDir {
            name: "default".to_string(),
            path: default_store_dir_for(home)?,
        }],
    })
}

/// The Basic Memory config file: `$BASIC_MEMORY_CONFIG_DIR/config.json`, else
/// `$XDG_CONFIG_HOME/basic-memory/config.json`, else `~/.basic-memory/config.json`.
/// An empty variable counts as unset.
pub fn config_path() -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("BASIC_MEMORY_CONFIG_DIR") {
        if !dir.is_empty() {
            return Ok(Path::new(&dir).join("config.json"));
        }
    }
    if let Ok(dir) = std::env::var("XDG_CONFIG_HOME") {
        if !dir.is_empty() {
            return Ok(Path::new(&dir).join("basic-memory").join("config.json"));
        }
    }
    let home = std::env::var("HOME").ok().filter(|home| !home.is_empty());
    default_config_path_for(home.as_deref())
}

/// Env-independent core of [`config_path`]'s final fallback.
fn default_config_path_for(home: Option<&str>) -> Result<PathBuf, String> {
    let home = home.filter(|home| !home.is_empty()).ok_or_else(|| {
        "$HOME is unset; set BASIC_MEMORY_CONFIG_DIR to the config dir".to_string()
    })?;
    Ok(Path::new(home).join(".basic-memory").join("config.json"))
}

/// The default store: `~/basic-memory` (the canonical store location).
pub fn default_store_dir() -> Result<PathBuf, String> {
    default_store_dir_for(std::env::var("HOME").ok().as_deref())
}

/// Env-independent core of [`default_store_dir`].
fn default_store_dir_for(home: Option<&str>) -> Result<PathBuf, String> {
    match home {
        Some(home) if !home.is_empty() => Ok(Path::new(home).join("basic-memory")),
        _ => Err("$HOME is unset; pass a store path explicitly".to_string()),
    }
}

/// Parses the `projects` registry: a map of project name → path (a JSON
/// string) or name → object with a `path` field (other upstream fields, such
/// as `mode`, are ignored). Entries without a usable path are skipped rather
/// than failing the whole registry; `~` expands against `home`.
fn parse_registry(text: &str, home: Option<&str>) -> Result<Vec<ProjectDir>, String> {
    let value: serde_json::Value = serde_json::from_str(text)
        .map_err(|error| format!("cannot parse Basic Memory config: {error}"))?;
    let projects = match value.get("projects") {
        None => return Ok(Vec::new()),
        Some(serde_json::Value::Object(map)) => map,
        Some(_) => {
            return Err("Basic Memory config `projects` is not an object".to_string());
        }
    };
    // serde_json's map is sorted by key, so the result is deterministic.
    let mut dirs = Vec::new();
    for (name, entry) in projects {
        let raw = match entry {
            serde_json::Value::String(path) => path.clone(),
            serde_json::Value::Object(fields) => match fields.get("path") {
                Some(serde_json::Value::String(path)) => path.clone(),
                _ => continue,
            },
            _ => continue,
        };
        dirs.push(ProjectDir {
            name: name.clone(),
            path: expand_tilde(&raw, home),
        });
    }
    Ok(dirs)
}

/// Expands a leading `~` (alone or before `/`) against `home`; any other form
/// (`~user/x`, relative paths) passes through untouched.
fn expand_tilde(raw: &str, home: Option<&str>) -> PathBuf {
    match (raw, home) {
        ("~", Some(home)) => PathBuf::from(home),
        (path, Some(home)) if path.starts_with("~/") => PathBuf::from(home).join(&path[2..]),
        (path, _) => PathBuf::from(path),
    }
}

/// Keeps registered dirs that exist on disk, deduplicated by resolved path.
fn existing_dedup(dirs: Vec<ProjectDir>) -> Vec<ProjectDir> {
    let mut seen = BTreeSet::new();
    let mut kept = Vec::new();
    for dir in dirs {
        if !dir.path.is_dir() {
            continue;
        }
        let key = std::fs::canonicalize(&dir.path).unwrap_or_else(|_| dir.path.clone());
        if seen.insert(key) {
            kept.push(dir);
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A unique scratch root for one test.
    fn scratch(name: &str) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("brainbag-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).expect("create scratch dir");
        path
    }

    #[test]
    fn expand_tilde_joins_home() {
        let home = Some("/home/u");
        assert_eq!(
            expand_tilde("~/notes", home),
            PathBuf::from("/home/u/notes")
        );
        assert_eq!(expand_tilde("~", home), PathBuf::from("/home/u"));
        // Non-~ paths and ~user forms pass through untouched.
        assert_eq!(expand_tilde("rel/notes", home), PathBuf::from("rel/notes"));
        assert_eq!(
            expand_tilde("~root/notes", home),
            PathBuf::from("~root/notes")
        );
        assert_eq!(expand_tilde("~/notes", None), PathBuf::from("~/notes"));
    }

    #[test]
    fn parse_registry_reads_string_and_object_paths() {
        let text = r#"{
            "default_project": "main",
            "projects": {
                "main": "~/basic-memory",
                "work": {"path": "/tmp/work", "mode": "rw"},
                "cloud-only": {"kind": "cloud"}
            }
        }"#;
        let dirs = parse_registry(text, Some("/home/u")).expect("parse registry");
        // Sorted by project name; the entry without a path is skipped.
        assert_eq!(
            dirs,
            vec![
                ProjectDir {
                    name: "main".to_string(),
                    path: PathBuf::from("/home/u/basic-memory")
                },
                ProjectDir {
                    name: "work".to_string(),
                    path: PathBuf::from("/tmp/work")
                },
            ]
        );
    }

    #[test]
    fn parse_registry_without_projects_is_empty() {
        assert_eq!(
            parse_registry(r#"{"default_project": "main"}"#, None).expect("parse registry"),
            Vec::new()
        );
    }

    #[test]
    fn parse_registry_errors_on_malformed_config() {
        assert!(parse_registry("not json", None).is_err());
        assert!(parse_registry(r#"{"projects": []}"#, None).is_err());
    }

    #[test]
    fn locate_with_falls_back_to_default_store_without_config() {
        let missing = scratch("missing").join("nope").join("config.json");
        let locations = locate_with(&missing, Some("/home/u")).expect("missing config falls back");
        assert_eq!(
            locations.project_dirs,
            vec![ProjectDir {
                name: "default".to_string(),
                path: PathBuf::from("/home/u/basic-memory")
            }]
        );
    }

    #[test]
    fn locate_with_empty_registry_falls_back_to_default_store() {
        let root = scratch("empty-registry");
        let config = root.join("config.json");
        std::fs::write(&config, r#"{"projects": {}}"#).expect("write config");
        let locations = locate_with(&config, Some("/home/u")).expect("empty registry falls back");
        assert_eq!(
            locations.project_dirs[0].path,
            PathBuf::from("/home/u/basic-memory")
        );
    }

    #[test]
    fn locate_with_keeps_existing_dirs_and_dedups() {
        let root = scratch("dedup");
        let notes = root.join("notes");
        std::fs::create_dir_all(&notes).expect("create store dir");
        let config = root.join("config.json");
        std::fs::write(
            &config,
            format!(
                r#"{{"projects": {{"x": "{}", "y": {notes:?}, "z": "/nonexistent/notes"}}}}"#,
                notes.display()
            ),
        )
        .expect("write config");
        let locations = locate_with(&config, Some("/home/u")).expect("resolve registry");
        // y dedups to the dir already kept for x; z does not exist on disk.
        assert_eq!(locations.project_dirs.len(), 1);
        assert_eq!(locations.project_dirs[0].name, "x");
        assert_eq!(locations.project_dirs[0].path, notes);
    }

    #[test]
    fn locate_with_errors_when_all_registered_dirs_are_missing() {
        let root = scratch("all-missing");
        let config = root.join("config.json");
        std::fs::write(
            &config,
            r#"{"projects": {"gone": "/nonexistent/brainbag-notes"}}"#,
        )
        .expect("write config");
        let error = locate_with(&config, Some("/home/u")).expect_err("all dirs missing");
        assert!(error.contains("no registered Basic Memory project directories"));
    }

    #[test]
    fn locate_with_errors_on_unreadable_config() {
        // A directory at the config path is a read error, not a fallback.
        let config_dir = scratch("config-is-dir");
        let error = locate_with(&config_dir, Some("/home/u")).expect_err("dir as config");
        assert!(error.contains("cannot read Basic Memory config"));
    }
}
