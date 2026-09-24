import { EmptyState, PrimaryAction } from "./EmptyState";

/** State-model: "Store missing" — the root has no Markdown at all. */
export function StoreMissingScreen({ storePath }: { storePath: string }) {
  return (
    <EmptyState
      eyebrow="Store missing"
      title="No memory store found"
      message={`The dashboard is pointed at ${storePath}, but no Markdown notes exist there yet. The PT installer wires basic-memory and seeds the store — or point BASIC_MEMORY_STORE_PATH at an existing notes folder.`}
      action={<PrimaryAction href="/">Re-probe</PrimaryAction>}
    />
  );
}

/** State-model: "Empty store" — root exists, zero entities. */
export function EmptyStoreScreen() {
  return (
    <EmptyState
      eyebrow="Empty store"
      title="The store is empty"
      message="Every AI client wired by the installer writes here over MCP. Create the seed note to give the knowledge layer a starting point."
      action={<PrimaryAction href="/notes?new=1">Create the seed note</PrimaryAction>}
    />
  );
}
