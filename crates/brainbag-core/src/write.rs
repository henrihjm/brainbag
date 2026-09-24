//! Safe writes for the note store: content hashing plus (later in the
//! engine's history) atomic temp-file + rename writes and conflict-checked
//! saves.

/// SHA-256 of raw file bytes — the conflict baseline carried on every note.
pub fn hash_bytes(bytes: &[u8]) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher.finalize().into()
}
