// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import { captureHash } from "../src/dedupe.js";

describe("captureHash", () => {
  it("is stable for the same URL and selection", () => {
    expect(captureHash("https://a.example/x", "same words")).toBe(
      captureHash("https://a.example/x", "same words"),
    );
  });

  it("changes when the URL changes", () => {
    expect(captureHash("https://a.example/x", "same words")).not.toBe(
      captureHash("https://a.example/y", "same words"),
    );
  });

  it("changes when the selection changes", () => {
    expect(captureHash("https://a.example/x", "one selection")).not.toBe(
      captureHash("https://a.example/x", "another selection"),
    );
  });

  it("treats a missing selection as the empty selection (page captures)", () => {
    expect(captureHash("https://a.example/x")).toBe(captureHash("https://a.example/x", ""));
    expect(captureHash("https://a.example/x")).toBe(
      captureHash("https://a.example/x", undefined),
    );
  });

  it("is a hex sha256", () => {
    expect(captureHash("https://a.example/x")).toMatch(/^[0-9a-f]{64}$/);
  });
});
