// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

// The docs collection: every page traces back to a README section or a
// configs/ template via the optional `source` frontmatter field.
const docs = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/docs" }),
  schema: z.object({
    title: z.string(), // page title, also the nav label
    description: z.string(), // one-line lede under the page title
    order: z.number(), // position in the docs sidebar
    source: z.string().optional(), // README section or configs file this page came from
  }),
});

export const collections = { docs };
