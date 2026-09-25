// Generates the committed sanitized NoteStore.sqlite fixture used by the
// Apple Notes parser tests on Linux. Run from apps/importer-cli/:
//
//   node test/fixtures/apple-notes/generate.mjs
//
// The fixture is minimal and fully synthetic: two accounts, five folders
// (one nested, one Recently Deleted), and eleven note rows exercising the
// documented parser surface — plain text, checklists, headings, lists, bold,
// links, block quotes, an attachment reference, same-title dedupe, a locked
// note, a trashed note, an empty body, and a corrupt body. No real user data.
import { gzipSync } from 'node:zlib'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import Database from 'better-sqlite3'

// --- minimal protobuf encoder (ICNote subset; see src/apple-notes/proto.ts) ---

function varint(value) {
  let n = BigInt(value)
  const bytes = []
  while (n > 127n) {
    bytes.push(Number(n & 0x7fn) | 0x80)
    n >>= 7n
  }
  bytes.push(Number(n))
  return Buffer.from(bytes)
}

function tag(field, wireType) {
  return varint((BigInt(field) << 3n) | BigInt(wireType))
}

function lenDelim(field, payload) {
  return Buffer.concat([tag(field, 2), varint(payload.length), payload])
}

function vint(field, value) {
  return Buffer.concat([tag(field, 0), varint(value)])
}

function paraStyle(style, opts = {}) {
  const parts = []
  if (style !== null) parts.push(vint(1, style))
  if (opts.indent) parts.push(vint(4, opts.indent))
  if (opts.todoDone !== undefined) parts.push(lenDelim(5, vint(2, opts.todoDone ? 1 : 0)))
  if (opts.blockQuote) parts.push(vint(8, 1))
  return Buffer.concat(parts)
}

function run(text, style = null, opts = {}) {
  const parts = [vint(1, text.length)]
  if (style !== null || opts.indent || opts.todoDone !== undefined || opts.blockQuote) {
    parts.push(lenDelim(2, paraStyle(style, opts)))
  }
  if (opts.fontHints) parts.push(vint(5, opts.fontHints))
  if (opts.link) parts.push(lenDelim(9, Buffer.from(opts.link, 'utf8')))
  if (opts.attachment) {
    const info = [lenDelim(1, Buffer.from(opts.attachment.identifier, 'utf8'))]
    if (opts.attachment.uti) info.push(lenDelim(2, Buffer.from(opts.attachment.uti, 'utf8')))
    parts.push(lenDelim(12, Buffer.concat(info)))
  }
  return Buffer.concat(parts)
}

/** Encode an ICNote body: root -> field 2 (version/doc) -> field 3 (note). */
function icNote(text, runs) {
  const note = [lenDelim(2, Buffer.from(text, 'utf8'))]
  for (const r of runs) note.push(lenDelim(5, r))
  return gzipSync(Buffer.concat([lenDelim(2, lenDelim(3, Buffer.concat(note)))]))
}

// --- schema (modern, iOS 16-style column set) ---

const DB_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'NoteStore.sqlite')
// Regeneration is deterministic: drop the previous fixture, then rebuild.
rmSync(DB_PATH, { force: true })
const db = new Database(DB_PATH)
db.exec(`
  CREATE TABLE ZICCLOUDSYNCINGOBJECT (
    Z_PK INTEGER PRIMARY KEY,
    Z_ENT INTEGER,
    ZNAME VARCHAR,
    ZTITLE1 VARCHAR,
    ZTITLE2 VARCHAR,
    ZOWNER INTEGER,
    ZPARENT INTEGER,
    ZFOLDER INTEGER,
    ZACCOUNT7 INTEGER,
    ZNOTEDATA INTEGER,
    ZISPASSWORDPROTECTED INTEGER,
    ZISPINNED INTEGER,
    ZMARKEDFORDELETION INTEGER,
    ZCREATIONDATE3 TIMESTAMP,
    ZMODIFICATIONDATE1 TIMESTAMP,
    ZIDENTIFIER VARCHAR
  );
  CREATE TABLE ZICNOTEDATA (
    Z_PK INTEGER PRIMARY KEY,
    Z_ENT INTEGER,
    ZNOTE INTEGER,
    ZDATA BLOB
  );
`)

// Core Data timestamps are seconds since 2001-01-01.
const core = (unixSeconds) => unixSeconds - 978307200
const JAN15 = core(1768469400) // 2026-01-15T09:30:00Z
const JAN16 = core(1768557600) // 2026-01-16T10:00:00Z
const FEB01 = core(1769904000) // 2026-02-01T00:00:00Z
const FEB02 = core(1769990400) // 2026-02-02T00:00:00Z

const insertObject = db.prepare(`INSERT INTO ZICCLOUDSYNCINGOBJECT
  (Z_PK, Z_ENT, ZNAME, ZTITLE1, ZTITLE2, ZOWNER, ZPARENT, ZFOLDER, ZACCOUNT7,
   ZNOTEDATA, ZISPASSWORDPROTECTED, ZISPINNED, ZMARKEDFORDELETION,
   ZCREATIONDATE3, ZMODIFICATIONDATE1, ZIDENTIFIER)
  VALUES (@pk, @ent, @name, @title1, @title2, @owner, @parent, @folder, @account7,
   @noteData, @locked, @pinned, @deleted, @created, @modified, @identifier)`)
const insertData = db.prepare('INSERT INTO ZICNOTEDATA (Z_PK, Z_ENT, ZNOTE, ZDATA) VALUES (?, ?, ?, ?)')

const blank = {
  pk: 0, ent: 17, name: null, title1: null, title2: null, owner: null, parent: null,
  folder: null, account7: null, noteData: null, locked: null, pinned: null,
  deleted: null, created: null, modified: null, identifier: null,
}

let dataPk = 1
function note({ pk, title, folder, account = 1, body = null, locked = false, created = JAN15, modified = JAN16 }) {
  const object = { ...blank, pk, title1: title, folder, account7: account, locked: locked ? 1 : null, created, modified }
  if (body !== null) {
    insertData.run(dataPk, 17, pk, body)
    object.noteData = dataPk
    dataPk += 1
  }
  insertObject.run(object)
}

// Accounts and folders.
insertObject.run({ ...blank, pk: 1, name: 'iCloud', identifier: 'account-icloud' })
insertObject.run({ ...blank, pk: 2, name: 'On My Mac', identifier: 'account-on-my-mac' })
insertObject.run({ ...blank, pk: 10, title2: 'Notes', owner: 1 })
insertObject.run({ ...blank, pk: 11, title2: 'Work', owner: 1 })
insertObject.run({ ...blank, pk: 12, title2: '2026', owner: 1, parent: 11 })
insertObject.run({ ...blank, pk: 13, title2: 'Recently Deleted', owner: 1 })
insertObject.run({ ...blank, pk: 20, title2: 'Notes', owner: 2 })

const nl = '\n'

// 100: checklist note (todos + plain paragraph).
note({
  pk: 100,
  title: 'Grocery list',
  folder: 10,
  body: icNote(`Grocery list${nl}milk and coffee${nl}Milk${nl}Eggs${nl}Coffee${nl}`, [
    run('Grocery list', 0),
    run(nl),
    run('milk and coffee'),
    run(nl),
    run('Milk', 103, { todoDone: false }),
    run(nl),
    run('Eggs', 103, { todoDone: false }),
    run(nl),
    run('Coffee', 103, { todoDone: true }),
    run(nl),
  ]),
})

// 101: heading, dot list, numbered list, bold + link runs, block quote.
note({
  pk: 101,
  title: 'Meeting notes',
  folder: 11,
  body: icNote(
    `Meeting notes${nl}Decisions${nl}ship the importer${nl}first${nl}second${nl}See the spec page${nl}quoted wisdom${nl}`,
    [
      run('Meeting notes', 0),
      run(nl),
      run('Decisions', 1),
      run(nl),
      run('ship the importer', 100),
      run(nl),
      run('first', 102),
      run(nl),
      run('second', 102),
      run(nl),
      run('See '),
      run('the spec ', null, { fontHints: 1 }),
      run('page', null, { link: 'https://example.com/spec' }),
      run(nl),
      run('quoted wisdom', null, { blockQuote: true }),
      run(nl),
    ],
  ),
})

// 102: locked note — encrypted-at-rest bodies must be reported, never parsed.
// The blob here is deliberately invalid compressed data.
note({
  pk: 102,
  title: 'Locked recipe',
  folder: 10,
  locked: true,
  body: Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]),
})

// 103: trashed note — in the Recently Deleted folder.
note({
  pk: 103,
  title: 'Trashed memo',
  folder: 13,
  body: icNote(`Trashed memo${nl}deleted draft${nl}`, [
    run('Trashed memo', 0),
    run(nl),
    run('deleted draft'),
    run(nl),
  ]),
})

// 104: note under the local "On My Mac" account.
note({
  pk: 104,
  title: 'Scratch pad',
  folder: 20,
  account: 2,
  body: icNote(`Scratch pad${nl}local thoughts${nl}`, [
    run('Scratch pad', 0),
    run(nl),
    run('local thoughts'),
    run(nl),
  ]),
})

// 105: note in a nested folder (Work/2026).
note({
  pk: 105,
  title: 'Archived note',
  folder: 12,
  created: FEB01,
  modified: FEB02,
  body: icNote(`Archived note${nl}from the archive folder${nl}`, [
    run('Archived note', 0),
    run(nl),
    run('from the archive folder'),
    run(nl),
  ]),
})

// 106: note row with no stored body.
note({ pk: 106, title: 'Empty note', folder: 10, body: null })

// 107: unlocked note whose body fails to decompress/decode.
note({ pk: 107, title: 'Corrupt body', folder: 10, body: Buffer.from([0xde, 0xad, 0xbe, 0xef]) })

// 108 + 109: same-title notes in one folder — deterministic (2) dedupe.
for (const pk of [108, 109]) {
  note({
    pk,
    title: 'Ideas',
    folder: 10,
    body: icNote(`Ideas${nl}idea number ${pk}${nl}`, [
      run('Ideas', 0),
      run(nl),
      run(`idea number ${pk}`),
      run(nl),
    ]),
  })
}

// 110: attachment reference — placeholders, binaries are a v1 non-goal.
note({
  pk: 110,
  title: 'Trip ideas',
  folder: 10,
  body: icNote(`Trip ideas${nl}see the photo${nl}inline: ${nl}`, [
    run('Trip ideas', 0),
    run(nl),
    run('see the photo'),
    run(nl),
    run('inline: ', null, {
      attachment: { identifier: 'x-coredata://xx/AA000000-0000', uti: 'com.apple.notes-gallery' },
    }),
    run(nl),
  ]),
})

db.close()
console.log('fixture written:', path.join(path.dirname(fileURLToPath(import.meta.url)), 'NoteStore.sqlite'))
