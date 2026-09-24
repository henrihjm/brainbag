---
title: Broken Note
type: note
tags: [security
---

This file has deliberately broken frontmatter: the tags flow sequence is never
closed, so YAML parsing fails. The dashboard must surface it as a parse error
in Health and open it in raw source mode — never crash.
