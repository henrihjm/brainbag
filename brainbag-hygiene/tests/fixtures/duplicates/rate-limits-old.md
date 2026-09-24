---
title: API throttling notes
type: note
permalink: rate-limits-old
status: archived
created: 2026-02-14
modified: 2026-03-03
---

- [decision] Rate limits are enforced per API key, not per IP

## Limits

The public API allows 60 requests per minute per API key. Bursts up to 120
requests are tolerated for a few seconds before the gateway answers 429.
