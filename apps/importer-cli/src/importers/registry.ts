import type { Importer, SourceId } from '../types.js'
import { obsidianImporter } from './obsidian.js'

/**
 * Built-in importers, keyed by source id. Each source ships in its own PR;
 * a new importer adds one line here (and a README row).
 */
export const builtInImporters: Partial<Record<SourceId, Importer>> = {
  obsidian: obsidianImporter,
}
