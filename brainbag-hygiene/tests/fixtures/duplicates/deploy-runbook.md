---
title: Deploy runbook
type: note
tags:
  - ops
permalink: deploy-runbook
created: 2026-04-20
modified: 2026-06-01
---

- [learning] Deploys are blue-green through the edge proxy

## Rollout

Ship to the idle slot, warm it with synthetic traffic, then flip the proxy.
Rollback is flipping the proxy back; the old slot stays warm for an hour.
