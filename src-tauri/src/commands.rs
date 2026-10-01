// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! Thin Tauri command wrappers — every UI feature reduces to one of these
//! (the spec's IPC contract). All logic lives in the `vault` module.

use tauri::State;

use crate::frontmatter::NoteWrite;
use crate::search::SearchHit;
use crate::vault::{Note, Vault, VaultError};

#[tauri::command]
pub fn list_notes(vault: State<Vault>) -> Result<Vec<Note>, VaultError> {
    vault.list_notes()
}

#[tauri::command]
pub fn read_note(vault: State<Vault>, path: String) -> Result<Note, VaultError> {
    vault.read_note(&path)
}

#[tauri::command]
pub fn write_note(vault: State<Vault>, path: String, doc: NoteWrite) -> Result<Note, VaultError> {
    vault.write_note(&path, &doc)
}

#[tauri::command]
pub fn delete_note(vault: State<Vault>, path: String) -> Result<(), VaultError> {
    vault.delete_note(&path)
}

#[tauri::command]
pub fn search(vault: State<Vault>, query: String) -> Result<Vec<SearchHit>, VaultError> {
    crate::search::run(vault.inner(), &query)
}
