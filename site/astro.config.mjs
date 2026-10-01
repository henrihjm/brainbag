// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

// brainbag.dev — pure static output: no server runtime, no env reads, so the
// build deploys unchanged from any static host.
export default defineConfig({
  site: "https://brainbag.dev",
  output: "static",
  integrations: [sitemap()],
});
