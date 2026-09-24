---
title: Rate limit policy
type: note
tags:
  - api
  - limits
permalink: rate-limit-policy
created: 2026-03-02T10:30:00
modified: 2026-05-12
---

- [decision] Rate limits are enforced per API key, not per IP
- [learning] The gateway answers 429 with a Retry-After header

## Limits

The public API allows 60 requests per minute per API key. Bursts up to 120
requests are tolerated briefly before the gateway answers 429.

## Headers

Every response includes X-RateLimit-Remaining. When it reaches zero the
gateway answers 429 with a Retry-After header naming the window reset.
