# Trust model — team memory spaces

**Said plainly: this is access control by file permissions and review
workflows, enforced by GitHub, on plaintext files — not cryptography.** Anyone
with read access has everything; admins hold the keys to the gates.

A team space protects **the shared branch, at merge time**. It does not
protect content from anyone who has access, and it is not designed to:
possession of a clone is possession of the knowledge. That is the honest trade
for a store that stays a folder of Markdown you can grep.

## What governs each surface

| Surface | What governs it | Honest limits |
|---|---|---|
| Reading a topic | Repository access — the collaborator grant | Plaintext. Any reader reads every topic; per-topic read secrecy does not exist here. |
| Writing locally | Nothing — by design | Any collaborator, and any MCP client they run, writes plaintext in their own clone; the gate is never consulted locally. |
| Merging to main | Branch protection + CODEOWNERS — the actual ACL | Enforced by GitHub at merge; admins can bypass, and can rewrite the protection itself even with no-bypass enabled. |
| Topic scoping | CODEOWNERS path patterns + catch-all | Last matching line wins; unowned paths would need no review — the `/topics/**` catch-all and `check-topic-coverage.sh` keep coverage total. |
| Branch history | Protection blocks force-push to main | Feature branches stay force-pushable by their authors. |
| Secrets | Convention only (`AGENTS.md`) | Nothing here protects content once it is in git history; the rule is: never write secrets in notes. |

## Failure modes, named

**Plaintext reads are ungated.** Any collaborator can read every topic. A
topic grants write-approval rights, not confidentiality. If knowledge must be
unreadable for some teammates, a git-hosted plaintext store is the wrong tool
for it — keep it out of the space.

**Local writes are ungated.** The gate sits between a pull request and main,
nowhere else. A collaborator (or their MCP client) edits, commits, and runs
code freely in their own clone; nothing consults CODEOWNERS until a PR aims
at main. Local copies can always diverge from the reviewed state.

**Admin bypass.** A repo admin can merge around the gate, and can rewrite or
remove the branch protection itself even with `enforce_admins: true` — the
"no bypass" setting only forces admins to acknowledge a warning in the UI; it
does not stop them. Admins are inside the trust boundary by definition.

**Self-approval — mitigated, not eliminated.** `require_last_push_approval`
blocks the PR author from approving their own final push, and
`dismiss_stale_reviews` withdraws prior approvals when new commits land. What
protection cannot do is stop two collaborators from approving each other's
work — review quality is a people matter, not a settings matter.

**Feature branches are force-pushable.** Protection blocks force-pushes to
main but not to feature branches: an author can rewrite their own branch
after a review, which can be used to bait or dismiss stale approvals. Main's
history is unaffected either way.

**Unowned paths would silently need no review.** CODEOWNERS matches by path,
and a path matched by no line falls outside the ACL. The scaffold's
`/topics/**` catch-all plus the `check-topic-coverage.sh` check (which fails
CI when a `topics/<topic>/` folder has no owning line) exist to keep the
coverage total.

**Secrets in history are unrecoverable here.** Nothing in this kit encrypts
content or scrubs git history. Once a secret is committed to the space, every
reader has it forever (until history is rewritten by an admin). The only
defense is the convention: never write secrets, tokens, or credentials in
notes — stated in `AGENTS.md`.

## Preconditions the kit documents but cannot enforce

- A **private** space repo with CODEOWNERS requires a paid GitHub plan (Pro,
  Team, or Enterprise) — GitHub Free covers public repositories only.
- On a personal-account repo, topic owners are individual `@usernames`, not
  `@org/team` mentions, and each named owner must have write access.
- Hosting for the first real space — private-with-paid-plan, public, or
  org-hosted — is the space owner's call. The kit's code is identical in
  every case.

For contrast: upstream's official team path is the paid Basic Memory Cloud,
which holds the same knowledge hosted server-side. The git-hosted space
trades cloud convenience for file ownership — with exactly these gates and
no others.
