---
title: Bad Permalink Shape
permalink: Bad-Permalink-Shape
type: note
format_version: 1
---

A v1 note whose permalink fails the kebab-segment pattern `^[a-z0-9]+([-/][a-z0-9]+)*$` because it carries uppercase characters. Expected finding: `permalink.shape` (warning). The permalink still identifies this note uniquely, so no duplicate is reported, and it normalizes to the filename stem under case/dash normalization, so no divergence is reported.
