---
title: Ship the iOS beta before offline sync
type: decision
tags: [ios, scope]
permalink: ship-ios-beta-before-offline-sync
created: 2026-09-16
modified: 2026-09-16
---
## Context
Offline capture works; conflict-free sync does not. Waiting for sync means missing the October window the desktop launch creates.

## Decision
- [decision] Ship the TestFlight beta with manual refresh and no offline sync

## Consequences
Priya's rule stands — nothing ships that silently drops a note — so the beta shows a visible "not synced yet" state instead of pretending. Sync becomes the first post-launch milestone with a real date.

- relates_to [[companion-ios-app]]
- relates_to [[priya-sharma]]
