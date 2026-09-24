//! brainbag-core — the note engine behind the `brainbag serve` dashboard.
//!
//! One engine owns all reads and writes of the external basic-memory Markdown
//! store: parsing with frontmatter round-trip, the wikilink + relations graph,
//! an in-memory index with search, memory-health checks, and atomic,
//! conflict-checked saves. The serve binary and the future doctor CLI are
//! thin consumers of this API.
//!
//! The note format contract is pinned against basic-memory 0.23.2 (upstream
//! commit `c0bd87c`): standard frontmatter fields `title`, `type`, `tags`,
//! `permalink` (plus `created`/`modified` as metadata), custom fields
//! preserved verbatim, observations `- [category] content`, relations
//! `- type [[target]] (context)`.

pub mod datetime;
pub mod frontmatter;
pub mod graph;
pub mod health;
pub mod index;
pub mod note;
pub mod store;
pub mod write;

pub use frontmatter::Frontmatter;
pub use graph::{GraphEdge, GraphNode, NoteRefs, Resolver};
pub use health::{run_checks, HealthCheck, HealthFinding, HealthOptions, Severity};
pub use index::{Index, SearchHit};
pub use note::{
    derive_permalink, parse_note, FrontmatterError, FrontmatterState, Link, LinkKind, Note,
    Observation, Relation,
};
pub use store::{load_store, LoadOutcome, Skipped, StoreError};
pub use write::{atomic_write, create_note, hash_bytes, save_note, SaveError, WriteError};
