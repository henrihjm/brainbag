import Link from "next/link";
import { getStore, getStoreRoot } from "@/lib/store-root";
import { probeStorePresence } from "@/lib/server/store-presence";
import { attempt } from "@/lib/server/attempt";
import { decodeNotePath } from "@/lib/note-path";
import { StoreError } from "@/lib/store";
import { NoteDetail } from "@/components/notes/NoteDetail";
import { EmptyState } from "@/components/ui/EmptyState";
import { StoreMissingScreen } from "@/components/ui/StoreStates";
import { ErrorStateScreen } from "@/components/ui/ErrorState";

export const dynamic = "force-dynamic";

type RouteParams = Promise<{ path: string[] }>;

export default async function NoteDetailPage({ params }: { params: RouteParams }) {
  const { path: segments } = await params;
  const notePath = decodeNotePath(segments);

  const presence = await probeStorePresence();
  if (!presence.exists) {
    return <StoreMissingScreen storePath={getStoreRoot()} />;
  }

  const result = await attempt(() => getStore().read(notePath));
  if (result.error !== null) {
    if (result.errorStore instanceof StoreError && result.errorStore.code === "NOT_FOUND") {
      return (
        <EmptyState
          eyebrow="Not found"
          title="Note not found"
          message={`No note at “${notePath}”. It may have been deleted by another client — the store is a git-syncable notes folder, so git history is the recovery path.`}
          action={
            <Link href="/notes" className="text-sm text-foreground underline underline-offset-4 hover:opacity-70">
              Back to notes
            </Link>
          }
        />
      );
    }
    return <ErrorStateScreen what="the note" detail={result.error} />;
  }

  return <NoteDetail entity={result.data} />;
}
