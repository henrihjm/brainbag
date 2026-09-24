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
