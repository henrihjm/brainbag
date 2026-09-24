import type { ConnectorRegistry } from "../connectors/connector-registry";
import type { ImportableFile } from "../connectors/source-connector";
import type { EventRepository } from "../events/event-repository";

/**
 * What an import attempt ended as. Both failure kinds guarantee the store
 * was untouched: connectors fail loudly before anything is parsed, and the
 * repository validates a whole batch before writing any of it.
 */
export type ImportOutcome =
  | {
      kind: "imported";
      connectorId: string;
      displayName: string;
      imported: number;
      skipped: number;
    }
  | { kind: "unsupported"; fileName: string }
  | { kind: "failed"; fileName: string; reason: string };

interface ImportExportFileInput {
  file: ImportableFile;
  /** Read-only use: lookup only; registrations belong to the importers slice. */
  registry: ConnectorRegistry;
  repository: EventRepository;
}

/**
 * Route a user-offered export file through the registry, parse it with the
 * claiming connector, and save the events. Never throws — every ending is
 * an {@link ImportOutcome} the UI can present.
 */
export async function importExportFile(
  input: ImportExportFileInput,
): Promise<ImportOutcome> {
  const { file, registry, repository } = input;

  const connector = registry.findByFile(file);
  if (!connector) {
    return { kind: "unsupported", fileName: file.name };
  }

  try {
    const parsed = connector.parse(file);
    const saved = await repository.save(parsed.events);
    return {
      kind: "imported",
      connectorId: connector.id,
      displayName: connector.displayName,
      imported: saved.imported,
      skipped: saved.skipped,
    };
  } catch (cause) {
    if ((cause as { name?: string }).name === "UnsupportedImportError") {
      return { kind: "unsupported", fileName: file.name };
    }
    return {
      kind: "failed",
      fileName: file.name,
      reason: cause instanceof Error ? cause.message : "Unknown parse error",
    };
  }
}
