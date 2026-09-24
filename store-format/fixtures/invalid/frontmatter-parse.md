---
title: "Broken Front Matter
permalink: broken-front-matter
---

The front matter block above cannot be parsed as YAML: the title's quote never closes, so the scanner runs off the end of the document. Expected finding: `frontmatter.parse` (error). No other rule can be evaluated against unparseable front matter.
