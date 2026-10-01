// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { ImportPlan, UndoPlanItem } from './types.js'

/** Detailed listing is capped so a 10,000-note plan stays readable. */
const DETAIL_LIMIT = 50

/** Grouped, capped rendering of an import plan (used by --dry-run). */
export function renderPlan(plan: ImportPlan): string {
  const creates = plan.notes.filter((n) => n.action === 'create')
  const updates = plan.notes.filter((n) => n.action === 'update')
  const skipNotes = plan.notes.filter((n) => n.action === 'skip')
  const skippedCount = skipNotes.length + plan.skipped.length
  const lines = [
    `Plan for ${plan.source}: ${creates.length} create, ${updates.length} update, ${skippedCount} skipped`,
  ]
  pushGroup(
    lines,
    'create',
    creates.map((n) => `${n.targetPath}  <- ${n.sourceItem}`),
  )
  pushGroup(
    lines,
    'update',
    updates.map((n) => `${n.targetPath}  <- ${n.sourceItem} (existing note will be backed up)`),
  )
  pushGroup(lines, 'skipped', [
    ...skipNotes.map((n) => `${n.targetPath} — ${n.reason ?? 'skipped'}`),
    ...plan.skipped.map((s) => `${s.sourceItem} — ${s.reason}`),
  ])
  return lines.join('\n')
}

/** Restore-plan rendering for `undo --dry-run`. */
export function renderUndoPlan(manifestId: string, items: UndoPlanItem[]): string {
  const lines = [`Undo plan for ${manifestId}: ${items.length} file(s) would change`]
  for (const item of items) {
    lines.push(
      item.action === 'delete'
        ? `  delete  ${item.file} (created by the import)`
        : `  restore ${item.file} from backup ${item.backup ?? '(missing!)'}`,
    )
  }
  return lines.join('\n')
}

function pushGroup(lines: string[], label: string, items: string[]): void {
  if (items.length === 0) return
  lines.push(`  ${label}:`)
  for (const item of items.slice(0, DETAIL_LIMIT)) lines.push(`    - ${item}`)
  if (items.length > DETAIL_LIMIT) {
    lines.push(`    … and ${items.length - DETAIL_LIMIT} more`)
  }
}
