#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

#
# Owner-run, one-time: protect main and invite collaborators, so every change
# to shared knowledge lands as a reviewed pull request. This script IS the
# space's ACL setup — branch protection plus CODEOWNERS is the gate.
#
# Requirements: `gh` installed and logged in with ADMIN rights on this repo.
# The script never asks for or handles tokens itself — `gh` supplies auth.
#
# Usage:
#   ./setup-protection.sh --dry-run [--collaborators=a,b,c]
#   ./setup-protection.sh [--collaborators=a,b,c]
#
# SPACE_COLLABORATORS env var works too; with no collaborators given, only
# branch protection is set up.

set -euo pipefail

say()  { printf '%s\n' "$1"; }
fail() { printf 'error: %s\n' "$1" >&2; exit 1; }

DRY_RUN=false
COLLABORATORS="${SPACE_COLLABORATORS:-}"

for arg in "$@"; do
  case "$arg" in
    --dry-run)          DRY_RUN=true ;;
    --collaborators=*)  COLLABORATORS="${arg#--collaborators=}" ;;
    -h|--help)          sed -n '2,15p' "$0"; exit 0 ;;
    *)                  fail "unknown argument: $arg (usage: $0 [--dry-run] [--collaborators=a,b,c])" ;;
  esac
done

# --- Resolve the repo from this clone's origin --------------------------------

command -v git >/dev/null 2>&1 || fail "git is required"
REMOTE_URL=$(git remote get-url origin 2>/dev/null) \
  || fail "no 'origin' remote — run this inside the space repo clone"
OWNER_REPO=${REMOTE_URL#*github.com[:/]}
OWNER_REPO=${OWNER_REPO%.git}
if [ -z "$OWNER_REPO" ] || [ "$OWNER_REPO" = "$REMOTE_URL" ]; then
  fail "could not parse owner/repo from origin '$REMOTE_URL'"
fi

# --- The exact branch-protection payload ---------------------------------------
# Field names verified against the GitHub REST branch-protection docs:
#   required_pull_request_reviews{ require_code_owner_reviews,
#   dismiss_stale_reviews, require_last_push_approval }, enforce_admins,
#   restrictions. enforce_admins=true means no quiet admin bypass at merge.

read -r -d '' PAYLOAD <<'JSON' || true
{
  "required_status_checks": null,
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "require_code_owner_reviews": true,
    "dismiss_stale_reviews": true,
    "require_last_push_approval": true
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON

PROTECT_CMD="gh api -X PUT repos/${OWNER_REPO}/branches/main/protection --input -"

say "Repo: ${OWNER_REPO}"
say "Protection payload (required_pull_request_reviews: code owners required,"
say "stale approvals dismissed, last push needs approval; enforce_admins: true):"
printf '%s\n' "$PAYLOAD"

if $DRY_RUN; then
  say ""
  say "DRY RUN — nothing was sent. The real run does exactly this:"
  say ""
  say "  ${PROTECT_CMD} <<'JSON'"
  printf '%s\n' "$PAYLOAD" | sed 's/^/  /'
  say "  JSON"
  if [ -n "$COLLABORATORS" ]; then
    say ""
    say "  # Collaborator invites (permission: push):"
    IFS=',' read -r -a USERS <<< "$COLLABORATORS"
    for user in "${USERS[@]}"; do
      say "  gh api -X PUT repos/${OWNER_REPO}/collaborators/${user} -f permission=push"
    done
  else
    say ""
    say "  (no collaborators given — pass --collaborators=a,b,c to also see the invite commands)"
  fi
  exit 0
fi

# --- Real run: verify credentials BEFORE writing anything ----------------------

command -v gh >/dev/null 2>&1 \
  || fail "gh is required for the real run (brew install gh / apt install gh), then: gh auth login"

if ! gh auth status >/dev/null 2>&1; then
  fail "gh is not authenticated — run 'gh auth login' first. Admin credentials on ${OWNER_REPO} are required; this script never handles tokens itself."
fi

ADMIN=$(gh api "repos/${OWNER_REPO}" --jq '.permissions.admin')
[ "$ADMIN" = "true" ] \
  || fail "your gh login does not have admin rights on ${OWNER_REPO} — branch protection needs admin"

# --- Protect main ---------------------------------------------------------------

say "Protecting main on ${OWNER_REPO}…"
printf '%s' "$PAYLOAD" | gh api -X PUT "repos/${OWNER_REPO}/branches/main/protection" --input -
say "Done — main now requires a code-owner review and cannot take force-pushes."

# --- Invite collaborators -------------------------------------------------------

if [ -z "$COLLABORATORS" ]; then
  say "No collaborators given — skipping invites (pass --collaborators=a,b,c)."
  exit 0
fi

IFS=',' read -r -a USERS <<< "$COLLABORATORS"
for user in "${USERS[@]}"; do
  [ -n "$user" ] || continue
  say "Inviting ${user}…"
  gh api -X PUT "repos/${OWNER_REPO}/collaborators/${user}" -f permission=push >/dev/null
  say "Invite sent to ${user} — they must accept it for topic ownership to apply."
done

say ""
say "Setup complete. The ACL is live from the first merge: PRs touching"
say "/topics/<topic>/ need the owning @username's approval (see .github/CODEOWNERS)."
