---
title: API rate limits
type: note
tags:
  - api
  - limits
permalink: api-rate-limits
created: 2026-03-01T09:00:00
modified: 2026-05-10
---

- [decision] Rate limits are enforced per API key, not per IP
- [learning] The gateway answers 429 with a Retry-After header

## Limits

The public API allows 60 requests per minute per API key. Bursts up to 120
requests are tolerated for a few seconds before the gateway answers 429.

## Headers

Every response includes X-RateLimit-Remaining. When it reaches zero the
gateway answers 429 with a Retry-After header set to the window reset.
