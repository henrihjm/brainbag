import { describe, expect, it } from "vitest";

import { ConnectorRegistry } from "@/lib/connectors/connector-registry";
import {
  UnsupportedImportError,
  type SourceConnector,
} from "@/lib/connectors/source-connector";
import { importExportFile } from "@/lib/dashboard/import-flow";
import type {
  EventRepository,
  SaveResult,
} from "@/lib/events/event-repository";
import { makeLearningEvent } from "@/lib/events/testing";

const FILE = { name: "conversations.json", text: "{}" };

function stubConnector(
  overrides: Partial<SourceConnector> = {},
): SourceConnector {
  return {
    id: "stub",
    displayName: "Stub export",
    canImport: () => true,
    parse: () => ({ events: [makeLearningEvent()], skipped: 0 }),
    ...overrides,
  };
}

function stubRepository(
  saveResult: SaveResult = { imported: 1, skipped: 0 },
): EventRepository & { saved: number } {
  let saved = 0;
  return {
    get saved() {
      return saved;
    },
    async save() {
      saved += 1;
      return saveResult;
    },
    async list() {
      return [];
    },
    async count() {
      return 0;
    },
    async delete() {
      return false;
    },
    async clear() {
      // no state to drop
    },
  };
}

describe("importExportFile", () => {
  it("parses with the claiming connector and reports the save counts", async () => {
    const registry = new ConnectorRegistry().register(stubConnector());
    const repository = stubRepository({ imported: 3, skipped: 2 });

    const outcome = await importExportFile({
      file: FILE,
      registry,
      repository,
    });

    expect(outcome).toEqual({
      kind: "imported",
      connectorId: "stub",
      displayName: "Stub export",
      imported: 3,
      skipped: 2,
    });
    expect(repository.saved).toBe(1);
  });

  it("reports unsupported when no connector claims the file", async () => {
    const outcome = await importExportFile({
      file: FILE,
      registry: new ConnectorRegistry(),
      repository: stubRepository(),
    });

    expect(outcome).toEqual({
      kind: "unsupported",
      fileName: "conversations.json",
    });
  });

  it("maps UnsupportedImportError to an unsupported outcome", async () => {
    const registry = new ConnectorRegistry().register(
      stubConnector({
        parse: () => {
          throw new UnsupportedImportError("stub", FILE.name);
        },
      }),
    );

    const outcome = await importExportFile({
      file: FILE,
      registry,
      repository: stubRepository(),
    });

    expect(outcome).toEqual({
      kind: "unsupported",
      fileName: "conversations.json",
    });
  });

  it("maps other parse errors to a failed outcome with the reason", async () => {
    const registry = new ConnectorRegistry().register(
      stubConnector({
        parse: () => {
          throw new Error("boom");
        },
      }),
    );

    const outcome = await importExportFile({
      file: FILE,
      registry,
      repository: stubRepository(),
    });

    expect(outcome).toEqual({
      kind: "failed",
      fileName: "conversations.json",
      reason: "boom",
    });
  });

  it("maps repository save failures to a failed outcome", async () => {
    const registry = new ConnectorRegistry().register(stubConnector());
    const repository = stubRepository();
    const failing = Object.assign(repository, {
      async save() {
        throw new Error("disk full");
      },
    });

    const outcome = await importExportFile({
      file: FILE,
      registry,
      repository: failing,
    });

    expect(outcome).toEqual({
      kind: "failed",
      fileName: "conversations.json",
      reason: "disk full",
    });
  });
});
