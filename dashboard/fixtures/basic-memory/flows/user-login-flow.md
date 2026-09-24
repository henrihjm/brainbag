---
title: User Login Flow
type: flow
permalink: user-login-flow
tags:
  - flow
  - auth
---

Steps a user takes from the login screen to an authenticated session.

## Observations

- [step] Credentials submitted to the local auth endpoint #auth
- [caveat] Session token stored in an httpOnly cookie #security

## Relations

- implements [[Authentication Approaches]]
- links_to [[Henri Makivirta]]
- step_of [[User Onboarding Flow]]
