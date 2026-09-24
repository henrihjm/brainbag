import { EmptyState } from "./EmptyState";

/** State-model: "Error" — a screen's store read failed unexpectedly. */
export function ErrorStateScreen({ what, detail }: { what: string; detail?: string }) {
  return (
    <EmptyState
      eyebrow="Error"
      title={`Could not load ${what}`}
      message={
        detail
          ? `The filesystem read failed: ${detail}. The store may be inaccessible or the server needs a restart.`
          : "The filesystem read failed. The store may be inaccessible or the server needs a restart."
      }
    />
  );
}
