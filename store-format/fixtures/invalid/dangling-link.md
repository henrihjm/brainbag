---
title: Dangling Link
permalink: dangling-link
type: note
format_version: 1
---

## Relations

- relates_to [[Totally Nonexistent Note]]

The target resolves to no note under the four-step ladder (exact permalink, exact title, exact file path, unique case-insensitive alias), so the expected finding is `link.dangling` (warning). Dangling links are legal forward references, not errors.
