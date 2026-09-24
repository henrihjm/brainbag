import { notionImporter } from './notion.js'
import type { Importer, SourceId } from './types.js'

/**
 * The real importers, as they land (one PR per source). bin.ts passes this
 * map to realDeps(); tests import it directly to drive the real commands.
 */
export const builtInImporters: Partial<Record<SourceId, Importer>> = {
  notion: notionImporter,
}
