---
title: Security Requirements
type: requirement
permalink: security-requirements
tags:
  - security
---

Hard requirements the dashboard must honor before any remote surface exists.

## Observations

- [requirement] Never write the SQLite index; files are truth #safety
- [requirement] Atomic writes with conflict detection on every save #safety

## Relations

- applies_to [[PT Dashboard]]
