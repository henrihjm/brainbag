# Team setup

**Layers: kit + engine** — the space scaffold, `join-space.sh`, per-client configs, and `AGENTS.md` are this repository's (source of truth); the project registration and MCP server beneath them belong to [basic-memory](https://github.com/basicmachines-co/basic-memory), documented as consumed at pinned version **0.23.2**.

A **team space** is a separate git repo holding shared knowledge as plain Markdown, registered alongside your personal store as its own basic-memory project. Your personal store (`~/basic-memory`) stays everyone's default and is never touched by this flow. Changes to the shared branch land only as reviewed pull requests, with write access scoped per topic by GitHub branch protection plus CODEOWNERS. Nothing is encrypted and reads are not gated — what the space adds is **governance for the shared branch, not secrecy** ([the honest inventory](../../TRUST-MODEL.md)).

| Piece (kit layer) | Role |
| --- | --- |
| [`space/`](../../space/README.md) | Template repo: `topics/` folders, `.github/CODEOWNERS` (the actual ACL), lint CI, `setup-protection.sh` |
| `scripts/join-space.sh` | Teammate onboarding: clone, register as a project, print per-client wiring |
| [`configs/`](../../configs/) | Per-client MCP wiring — the same server; the space is addressed by project name |
| [`AGENTS.md`](../../AGENTS.md) | The team's format contract — copyable by design |

## Step 1 — Owner: seed the space repo (manual, one-time)

1. Create a new GitHub repo and copy [`space/`'s contents](../../space/README.md) into it as the repo root — keep the `.github/` folder.
2. Edit `.github/CODEOWNERS`: replace the example owners with real `@usernames` (on a personal-account repo, owners are individual users). Every named owner needs write access.
3. Push, then run `./setup-protection.sh --dry-run` to review the exact changes, and without the flag when they look right (it needs `gh` and admin rights on the repo).
4. Invite collaborators — `setup-protection.sh --collaborators=a,b,c` does it, or add them in Settings → Collaborators.

All of this is **manual**: the kit never creates remote repos or touches your GitHub. One plan caveat: CODEOWNERS on a **private** repo requires a paid GitHub plan — Free covers public repos only.

## Step 2 — Owner: drop in the team's format contract (manual)

Copy the kit's [`AGENTS.md`](../../AGENTS.md) into the space repo root, verbatim — it is written to be copyable. It pins the conventions every teammate's agent follows when writing shared notes: noun-like titles with kebab-case permalinks, `- [category]` observations, `[[wikilinks]]` relations, search-before-ask, and the team-space rules (explicit `project` targeting, PR-only writes, never secrets). Convention is enforced at review time, not by code — that is what the CODEOWNERS gate is for, and the scaffold's `check-topic-coverage.sh` keeps every topic owned.

## Step 3 — Teammate: join the space (manual; executable equivalent below)

From a clone of this kit:

```bash
scripts/join-space.sh <space-name> <owner/repo>
```

The script clones the space to `~/spaces/<name>` — deliberately **outside** your personal store, so graphs, indexes, and permalinks cannot mingle — registers it as a basic-memory project, and prints per-client wiring. It needs `git`, `gh`, `bm` (from [install.sh](personal-5-minutes.md)), and `jq`. Re-running is safe: an already-cloned space is reused, and re-registering an existing project reports "already exists" and exits clean.

The executable stand-in CI runs — the same two effects (a git repo with committed topics, a space on disk) without a remote:

```bash exec
git init -q -b main "$HOME/spaces/team-space" && mkdir -p "$HOME/spaces/team-space/topics/product" && printf '# Team Charter\n\n- [decision] One topic per folder; every topic has an owner in CODEOWNERS\n' > "$HOME/spaces/team-space/topics/product/team-charter.md" && git -C "$HOME/spaces/team-space" add -A && git -C "$HOME/spaces/team-space" -c user.name='Space Owner' -c user.email='owner@example.com' commit -m 'Seed team space knowledge'
```

```expect
exit: 0
contains: root-commit
```

That is the whole shared-vault git flow: the space is a folder of Markdown under git, and the only way knowledge reaches the team is commit → push branch → pull request — never a direct push to `main` (protection blocks it).

## Step 4 — Register the space as a project (executable)

This is what `join-space.sh` does against your real space; CI does it against the fixture:

```bash exec
bm project add team-space "$HOME/spaces/team-space"
```

```expect
exit: 0
contains: added successfully
```

```bash exec
bm project list --json | jq -r '.projects[] | .name'
```

```expect
exit: 0
contains: team-space
```

What you should see: the project appears in `basic-memory project list` next to your personal store — which **remains the default project**. Neither this flow nor `join-space.sh` ever calls `bm project default`.

## Step 5 — Use the space from any client (manual)

No new config is needed for clients already wired to basic-memory: address the space with the tools' `project` parameter (`project: team-space`), or search across all stores with `all_projects` — the rule [AGENTS.md](../../AGENTS.md) states as "search it explicitly." For a client that should see **only** the team store, register a second, locked MCP entry (`join-space.sh` prints the exact shape):

```json
{
  "mcpServers": {
    "basic-memory-team-space": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp", "--project", "team-space"]
    }
  }
}
```

Then open any MCP client and search the space (**manual**) — a known note should surface under its project-prefixed permalink.

## Who owns merge conflicts

- **Locally, nobody stops you.** Any collaborator (and their MCP client) edits and commits plaintext in their own clone; the gate is never consulted locally, so local copies can always diverge from the reviewed state.
- **The shared branch is GitHub's gate.** Branch protection blocks direct pushes and force-pushes to `main`; changes arrive only as pull requests, and a PR touching `topics/<topic>/` needs that topic's owner to approve. Last matching CODEOWNERS line wins, and the `/topics/**` catch-all keeps every topic owned.
- **The topic owner settles conflicts.** They review and approve the PR, so clashing edits to a topic are resolved by its owner before merge. What protection cannot stop is two collaborators approving each other's work — review quality is a people matter. [TRUST-MODEL.md](../../TRUST-MODEL.md) names every failure mode, including admin bypass.
- **Secrets: nobody can own them back.** Once committed, every reader has them forever (history rewriting is an admin act); the only defense is the convention — never write secrets in notes.

## Where to next

- Why a space is a separate repo rather than a folder inside `~/basic-memory`: [The store](../concepts/the-store.md) and [Sync](../concepts/sync.md).
- The exact commands behind steps 4–5 — projects and tools: [basic-memory CLI](../reference/basic-memory-cli.md).
- Bring existing team knowledge into a space: [Migration](migration.md) — imports target the current project.
