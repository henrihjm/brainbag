import type { Note } from './vault/types'

/**
 * Dev-only seed for `npm run dev` with `?mock=1` — dogfoods the editor flows
 * (and the conflict flow, via MockVaultClient.emit) in a plain browser when
 * the vault dev server's read-only backend cannot serve writes. Never
 * imported outside main.tsx's dev branch.
 */
export function seedNotes(): Note[] {
  const now = Math.floor(Date.now() / 1000)
  return [
    {
      path: 'meetings/2026-09-24 standup.md',
      title: '2026-09-24 standup',
      tags: ['work'],
      body:
        '# 2026-09-24 standup\n\n' +
        'Notes from today.\n\n' +
        '- Frontmatter round-trip test landed\n' +
        '- Watcher attribution copy agreed: "via watch event"\n',
      updatedAt: now - 60 * 60,
    },
    {
      path: 'decisions/editor stack.md',
      title: 'Editor stack',
      tags: ['decision', 'ui'],
      body:
        '# Editor stack\n\n' +
        'CodeMirror 6 for source, no WYSIWYG in the MVP.\n\n' +
        '| Option | Call |\n' +
        '| --- | --- |\n' +
        '| CodeMirror 6 | chosen |\n' +
        '| Monaco | too heavy for a pane |\n',
      updatedAt: now - 60 * 60 * 5,
    },
    {
      path: 'Conflict flow.md',
      title: 'Conflict flow',
      tags: ['ui'],
      body:
        '# Conflict flow\n\n' +
        'When a note changes on disk mid-edit:\n\n' +
        '1. Keep the local text\n' +
        '2. Offer exactly two outs — **Reload** (discard local) or **Overwrite** (write local)\n\n' +
        '> The banner names the event honestly: "via watch event". It never\n' +
        '> claims to know which tool wrote.\n',
      updatedAt: now - 60 * 60 * 26,
    },
  ]
}
