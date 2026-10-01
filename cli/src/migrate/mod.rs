// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! Reserved for the migration registry: one named migration per format bump,
//! each with before/after fixtures, dry-run diffing, and idempotency.
//!
//! Placeholder in this scaffold PR. The contract is the brainbag store format
//! spec v1; the v0 → v1 migration (stamp `format_version`, add `type`,
//! derive collision-safe permalinks) lands here.
