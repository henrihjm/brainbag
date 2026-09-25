import { getStoreRoot } from "@/lib/store-root";
import { probeStorePresence } from "@/lib/server/store-presence";
import { SearchScreen } from "@/components/search/SearchScreen";
import { EmptyStoreScreen, StoreMissingScreen } from "@/components/ui/StoreStates";

export const dynamic = "force-dynamic";

export default async function SearchPage() {
  const presence = await probeStorePresence();
  if (!presence.exists) return <StoreMissingScreen storePath={getStoreRoot()} />;
  if (presence.noteCount === 0) return <EmptyStoreScreen />;
  return <SearchScreen />;
}
