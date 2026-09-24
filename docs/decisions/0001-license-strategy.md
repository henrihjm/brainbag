# 0001 — License strategy and relicensing decision

- **Status:** Accepted — 2026-09-24
- **Decision:** brainbag is licensed **Apache-2.0** (copyright holder: Henri Makivirta). basic-memory stays an independently installed, unmodified external process reached only over its documented protocol (MCP over stdio) or its hosted cloud API (HTTPS).
- **Supersedes:** nothing. This is the canonical statement of the relicensing triggers and safe patterns; it is enforced by review and by the `license` CI gate (`scripts/check_license.sh`).

## Context

brainbag shipped without a license: under default copyright rules nobody outside
the repository could legally copy, modify, or use it. At the same time the
knowledge store brainbag is built around —
[basic-memory](https://github.com/basicmachines-co/basic-memory) — is licensed
AGPL-3.0, a strong copyleft license that would propagate to a combined work.

Roadmap work deepens the basic-memory integration (a hosted multi-user server,
possible bundling). Choosing the license before that lands is a one-PR change;
choosing it after means untangling contributor consent and inherited license
obligations. Today the window for a clean decision is open: one copyright
holder, no external contributions, no distributed releases with inherited
obligations. That window closes by accretion, not by announcement — the
trigger table below is what watches it.

## Why Apache-2.0

- Over **MIT**: Apache-2.0 adds an explicit patent grant with a retaliation
  clause — material protection for a multi-surface codebase (desktop app,
  web app, hosted server) with product trajectory.
- Over dual `MIT OR Apache-2.0`: dual licensing exists mainly to serve
  library consumers choosing an upstream; brainbag ships end-user
  applications, not libraries.
- Over **GPL-family licenses**: brainbag's architecture is built around
  driving an external AGPL program; a copyleft license on brainbag itself
  would add nothing the architecture doesn't already guarantee, and would
  constrain downstream adopters of the kit for no coupling reason.

## Boundary analysis

### The architectural line

The whole strategy rests on one line: brainbag processes and the basic-memory
process are **separate programs** separated by a documented protocol. Today's
topology keeps every brainbag surface on the safe side of it:

- **Spawn, not dependency.** `install.sh` defines the server as
  `uvx --prerelease=allow basic-memory mcp`, installs it with
  `uv tool install` when absent, and registers it with `claude mcp add`.
  Every stdio client template in `configs/` embeds the identical spawn line.
- **No code coupling.** No `basic-memory` / `basic_memory` dependency in any
  manifest (root and server `package.json`, `src-tauri/Cargo.toml`, either
  lockfile) and no vendored source anywhere in the tree.
- **Cloud path.** `configs/chatgpt.md` connects over HTTPS to Basic Memory
  Cloud (`cloud.basicmemory.com/mcp`) — a hosted service, not code.
- **Data interop.** brainbag may read and write `~/basic-memory` Markdown
  files directly; data-format interop acquires no code.

### Why the process boundary holds

The [GNU GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html) is the anchor.
Its entry on combining two parts into one program states that pipes, sockets,
and command-line arguments are "normally communication mechanisms between
separate programs", and that fork/exec without intimate communication leaves
the invoked program separate. What converts two programs into one combined
work is intimacy — shared or exchanged complex internal data structures,
dynamic linking, mutual function calls. brainbag's MCP client and
basic-memory's server exchange serialized JSON-RPC over stdio: a documented,
protocol-level, arm's-length interface any other client could speak. Three
things keep that reading strong, and all three must stay true:

1. the binary is installed and upgraded independently (`uv tool install`);
2. the protocol messages are plain data (MCP tool calls);
3. neither side imports the other's code.

### AGPL §13 does not bite this design

§13 of the AGPL requires a source offer to users who interact remotely with a
*modified* AGPL program. brainbag's hosted server (`server/`) spawning an
unmodified basic-memory locally does not modify it — §13 is not triggered by
the parent process being network-facing. It would bite if brainbag patched
basic-memory and served users through it, or if server and store legally
became one combined work exposed over the network.

### The boundary judgment is qualitative

"Intimate enough" is FSF language, not statute. Today brainbag is the easy
case: spawned binary, serialized protocol, independent install. The trigger
table exists so that every pattern below the line is a conscious, recorded
decision instead of an accident — enforced by code review and the CI gate,
not good intentions. This document is an engineering decision grounded in
the FSF's published guidance and the license texts; it is not legal advice.
If brainbag ever ships a commercial or enterprise distribution, run this
document past counsel.

## Relicensing triggers

Nine integration patterns and their license consequences. The three 🚫 rows
are hard triggers: landing any of them in brainbag's codebase makes brainbag
a combined work that must satisfy AGPL-3.0 (relicense, or split the module
out). They are code-review-enforced.

| # | Integration pattern | Legal shape | Consequence for brainbag | Source |
|---|---|---|---|---|
| 1 | Spawn independently installed binary over MCP stdio (today: `install.sh`, `configs/*`) | Separate programs; ordinary pipes IPC | None. Keep basic-memory's notices in the docs | FSF GPL FAQ — combining two parts into one program (pipes/sockets/argv as communication between separate programs) |
| 2 | HTTPS to Basic Memory Cloud (`configs/chatgpt.md`) | Network API to a hosted service; no code acquired | None from copyright; the service's ToS governs | AGPL-3.0 §13 scope (network interaction of a *modified* AGPL program); FSF GPL FAQ on network/server use |
| 3 | Read/write `~/basic-memory` Markdown files directly | Data-format interop; formats are not copyrightable subject matter | None | AGPL-3.0 §0/§2 ("work based on" the Program) — data exchanged with a program is not an adaptation of it |
| 4 | Bundle the unmodified binary inside brainbag's installer/package | Mere aggregation, if independence is preserved | Component obligations: preserve notices, offer corresponding source — not relicensing | AGPL-3.0 §5 (separate works in an aggregation) + §4 (notice preservation); FSF GPL FAQ — mere aggregation |
| 5 | Modify basic-memory and ship the modification | Modified AGPL program | Share the modifications; §13 source offer if network-served | AGPL-3.0 §4–§5 (modified works carry notices and license) + §13 (remote network interaction) |
| 6 | Accept external contributions without copyright assignment | Multi-holder brainbag code | Future relicensing needs each contributor's consent | Copyright-holder consent practice; FSF guidance on copyright assignment |
| 7 | `import basic_memory` (its Python package) inside a brainbag process | Linked derivative work | **Combined work must satisfy AGPL-3.0 → brainbag relicensed** (or the module split out) | AGPL-3.0 §5 (combined/modified works); FSF GPL FAQ — linking creates a combined work |
| 8 | Vendor/copy any basic-memory source — including a port or translation | Derivative of AGPL code; porting counts as adaptation | Same as #7 | AGPL-3.0 §0 (definition of "modify": translation and other adaptation included) + §4 |
| 9 | Link its libraries: FFI, dylib, WASM bundle of its code | Combined work | Same as #7 | AGPL-3.0 §5; FSF GPL FAQ — static and dynamic linking with GPL-covered software |

## Safe patterns

- Spawn the independently installed binary; speak MCP over stdio or HTTPS.
- Read and write the `~/basic-memory` Markdown store directly.
- Depend on basic-memory's documented protocol and CLI, never its internals.
- Keep basic-memory out of every manifest, lockfile, and vendored tree.
- Preserve basic-memory's attribution in `NOTICE` and the README.

## Bundling compliance checklist

If a release ever ships the basic-memory binary inside a brainbag installer
or package (row 4), each item is mandatory before the release:

1. The bundled binary is byte-identical to an upstream release — no patches,
   no wrapper scripts masquerading as patches. Any patch means a fork repo
   under AGPL-3.0, not a bundled binary.
2. basic-memory's license notice and attribution are preserved in the
   distributed package and surfaced in `NOTICE`.
3. Corresponding source for the exact bundled version is offered (link to
   the upstream tag; keep it reachable for the distribution's lifetime).
4. Independence is preserved: the bundle installs and upgrades separately;
   brainbag still speaks only the documented protocol.
5. Revisit this ADR and record the bundling decision in a new ADR.

## Enforcement

- `scripts/check_license.sh` + the `license` CI job: every in-scope source
  file carries the two-line SPDX/copyright header. Scope is repo-wide by
  pattern — `src/`, `apps/`, `server/`, the launcher extensions and MCP
  server package (`extensions/`, `brainbag-mcp/`, including `*.js` config
  sources), root config sources (`*.ts`, `*.mjs`, `*.js` at the repo root),
  both Rust crates (`src-tauri/`, `cli/`, including `build.rs` and
  integration tests) and every workspace crate (`crates/`), the Go module
  (`cmd/`, `internal/`), Python
  (`scripts/`, `tests/`, `store-format/`, `bench/`, `brainbag-hygiene/`),
  the site and local API packages (`site/`, `local-api/` — TypeScript and
  config sources; Astro `.astro` page templates stay unheadered, like
  prose), the Swift package sources (`Packages/` — `Package.swift` itself
  is a toolchain manifest and stays unheadered, like icons and lockfiles), and
  shell (`install.sh`, `bin/brainbag`, `scripts/*.sh`, `space/*.sh`,
  `tests/*.sh`) — so a surface that does not exist yet is covered the
  moment it lands. `LICENSE` must exist, and every manifest that supports
  a license field (all `package.json`, `Cargo.toml`, and PEP 621
  `pyproject.toml` manifests) must declare `Apache-2.0` — including the
  Raycast extension, whose manifest originally said MIT. Go modules
  (`go.mod`) and SwiftPM (`Package.swift`) carry no license field, so the
  repo `LICENSE` is their conveyance.
- Integration policy: rows 7–9 of the trigger table are blocked at review.
  A PR that imports, vendors, or links basic-memory code must either be
  rejected or supersede this ADR with a recorded relicensing decision.

## Re-open criteria

Revisit this decision when any of the following happens:

1. **Upstream basic-memory changes its license** — the boundary analysis
   must be re-run against the new license text.
2. **First external contributor** — future relicensing will need their
   consent; decide then whether to introduce a DCO/CLA or copyright
   assignment policy.
3. **First bundled release** — the bundling checklist above must be invoked.
4. **First commercial or enterprise distribution** — run this document past
   counsel before shipping.

## References

- [GNU GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html) — combining
  works, mere aggregation, linking, network use.
- [GNU AGPL-3.0 text](https://www.gnu.org/licenses/agpl-3.0.html) — §0
  (definitions, "modify"), §4 (verbatim copies), §5 (modified works and
  aggregation), §13 (remote network interaction).
- [Apache-2.0 text](https://www.apache.org/licenses/LICENSE-2.0) — patent
  grant, retaliation clause, NOTICE mechanism (§4d).
- [SPDX license identifiers](https://spdx.org/licenses/) — `Apache-2.0`.
