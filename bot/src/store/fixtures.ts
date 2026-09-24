/**
 * Shared fixture notes for store-writer and search tests.
 *
 * The spec's coordination note: the bot's TS writer and the desktop app's
 * future Rust frontmatter engine are two writers to one file convention, and
 * both toolchains' tests should share fixture notes. These byte fixtures model
 * the spec's sample note ("Deploy rollback procedure") plus a second note for
 * search ordering. When the Rust engine lands, its tests should import (or
 * copy) these same bytes.
 */

export const DEPLOY_ROLLBACK_NOTE = `---
title: Deploy rollback procedure
type: note
tags:
  - ops
  - deploy
permalink: deploy-rollback-procedure
---

# Deploy rollback procedure

- [decision] Roll back by redeploying the previous tag; never \`git revert\` on prod
- [context] Captured from Slack #incidents via /remember — author: hana, 2026-09-24
`;

export const ONBOARDING_NOTE = `---
title: Onboarding checklist
type: note
tags:
  - people
permalink: onboarding-checklist
---

# Onboarding checklist

- [decision] New hires get vault access on day one; bot access stays allowlisted
`;

export const FIXTURE_NOTES: Array<{ relativePath: string; content: string }> = [
  {
    relativePath: 'ops/deploy-rollback-procedure.md',
    content: DEPLOY_ROLLBACK_NOTE,
  },
  { relativePath: 'people/onboarding-checklist.md', content: ONBOARDING_NOTE },
];
