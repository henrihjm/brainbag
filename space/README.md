# Team space

A shared basic-memory store: plain Markdown in `topics/`, git-hosted, with
topic-scoped write access enforced by GitHub at merge time.

This folder is a **template**. The space owner seeds a new GitHub repo from
it; teammates clone that repo and register it as a second basic-memory
project with the kit's `scripts/join-space.sh`. Nothing here touches a
personal store (`~/basic-memory`) — the space lives outside it, and the
personal store stays each teammate's default project.

## Layout

    README.md                  this file
    topics/                    one folder per topic — topics/<topic>/
    .github/CODEOWNERS         per-topic owners + catch-all (the actual ACL)
    .github/workflows/ci.yml   lint for this repo (markdown + shell)
    .markdownlint.json         markdown lint config (kept deliberately lenient)
    check-topic-coverage.sh    fails CI when a topic has no owning line
    setup-protection.sh        owner-run one-time branch protection

## How topics work

Each topic is a folder under `topics/`: `topics/product/`, `topics/infra/`,
and so on. Notes inside are plain Markdown and follow the same conventions
as any basic-memory store (short titles, `[[wikilinks]]`, observations) —
see `AGENTS.md` in the kit.

Write access is scoped by topic through `.github/CODEOWNERS`: a pull request
touching `topics/<topic>/` needs the topic owner's approval before it can
merge. **Last matching line wins**, so per-topic lines go above the
`/topics/**` catch-all — the catch-all exists so nothing under `topics/` is
unowned, because an unowned path silently needs no code-owner review.

Reads are not gated: every collaborator can read every topic. This is access
control by file permissions and review workflows, not cryptography — the
kit's `TRUST-MODEL.md` carries the full, honest inventory of what this does
and does not protect.

## Seeding a space (owner, one-time)

1. Create a new GitHub repo and copy this folder's contents into it as the
   repo root (keep the `.github/` folder).
2. Edit `.github/CODEOWNERS` — replace the example owners with real
   `@usernames`. On a personal-account repo the owners are individual users,
   not `@org/team` mentions. Every named owner must have write access.
3. Push, then run `./setup-protection.sh --dry-run` to review the exact
   changes; run it without the flag when they look right. It needs `gh` and
   admin rights on the repo.
4. Invite collaborators (`setup-protection.sh` does this from
   `--collaborators=a,b,c`, or add them in Settings → Collaborators).

Note: CODEOWNERS on a **private** repo requires a paid GitHub plan (Pro,
Team, or Enterprise) — Free covers public repos only.

## Joining a space (teammate, minutes)

From the kit repo:

    scripts/join-space.sh <space-name> <owner/repo>

That clones the space to `~/spaces/<name>` (outside your personal store),
registers it as a basic-memory project, and prints per-client wiring. Then
open any MCP client and search the new project — a known note should surface
under its project-prefixed permalink.
