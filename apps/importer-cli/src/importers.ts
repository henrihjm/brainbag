/**
 * The built-in importer registry. Sources without a real importer yet are
 * absent — each lands in its own PR (spec art_nax4Okr5); registering one is a
 * one-line addition here plus its module.
 */
import type { Importer, SourceId } from './types.js'
import { keepImporter } from './importers/keep.js'
import { mdImporter } from './importers/md.js'

export const builtInImporters: Partial<Record<SourceId, Importer>> = {
  keep: keepImporter,
  md: mdImporter,
}
