---
title: Modified Before Created
permalink: modified-before-created
type: note
created: 2026-08-10T09:15:00Z
modified: 2026-08-01T14:30:00Z
format_version: 1
---

The `modified` timestamp is earlier than `created`. Both are engine-owned fields used for recency ordering. Expected finding: `timestamps.order` (warning). Migrate never rewrites these fields.
