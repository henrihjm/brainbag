---
title: Rate limits weekly digest
type: report
permalink: rate-limits-report
created: 2026-05-11
modified: 2026-05-11
---

- [decision] Rate limits are enforced per API key, not per IP

## Limits

The public API allows 60 requests per minute per API key. Bursts up to 120
requests are tolerated for a few seconds before the gateway answers 429.
