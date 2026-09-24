---
title: Missing Type
permalink: missing-type
format_version: 1
---

A v1 note with no `type` field at all. Expected finding: `type.required` (error, v1+). `brainbag migrate --to=1` would stamp `type: note` for this note.
