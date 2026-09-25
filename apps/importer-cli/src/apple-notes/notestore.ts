/**
 * Reader for Apple's `NoteStore.sqlite` — the SQLite database behind the
 * macOS Notes app (`~/Library/Group Containers/group.com.apple.notes/`).
 *
 * Schema facts (threeplanetssoftware/apple_cloud_notes_parser, AppleNoteStore.rb;
 * dunhamsteve/notesutils notes.md): note metadata lives in the wide
 * `ZICCLOUDSYNCINGOBJECT` table — titles `ZTITLE1`, folder FK `ZFOLDER`,
 * account FK `ZACCOUNT7`/`ZACCOUNT4`/`ZACCOUNT3` depending on iOS version,
 * creation `ZCREATIONDATE3` (or `ZCREATIONDATE1` on older stores), modification
 * `ZMODIFICATIONDATE1`, lock flag `ZISPASSWORDPROTECTED`, note-data FK
 * `ZNOTEDATA`; folders sit in the same table (`ZTITLE2`, account FK `ZOWNER`,
 * parent folder `ZPARENT`); accounts are rows with `ZNAME`. Bodies live in
 * `ZICNOTEDATA.ZDATA`. Which variant of a column exists varies by iOS version,
 * so the reader adapts to the columns actually present.
 *
 * Core Data timestamps are seconds since 2001-01-01 — add 978307200 for Unix.
 */

import path from 'node:path'
import Database from 'better-sqlite3'
import { ImportCliError } from '../errors.js'

/** Seconds between the Core Data epoch (2001-01-01) and the Unix epoch. */
const CORE_DATA_EPOCH_OFFSET = 978307200

export interface AppleAccount {
  pk: number
  name: string
}

export interface AppleFolder {
  pk: number
  title: string
  /** Owning account's Z_PK (ZOWNER), when present. */
  accountPk: number | null
  /** Parent folder's Z_PK (ZPARENT), null for top-level folders. */
  parentPk: number | null
  markedForDeletion: boolean
}

export interface AppleNoteRow {
  pk: number
  title: string | null
  folderPk: number | null
  accountPk: number | null
  created: Date | null
  modified: Date | null
  locked: boolean
  markedForDeletion: boolean
  /** Raw ZDATA blob (gzip/zlib protobuf) — null when the row has no body. */
  data: Buffer | null
}

export class NoteStore {
  private readonly db: Database.Database
  private readonly noteColumns: NoteColumns
  private readonly folderTitleColumn: string

  constructor(file: string) {
    try {
      // readonly: the user's Notes store is opened for reading only.
      this.db = new Database(file, { readonly: true, fileMustExist: true })
    } catch (cause) {
      throw new ImportCliError(`cannot open Apple Notes database ${file}: ${describe(cause)}`, 1, {
        cause,
      })
    }
    assertNoteStoreTables(this.db)
    this.noteColumns = resolveNoteColumns(this.db)
    this.folderTitleColumn = resolveFolderTitleColumn(this.db)
  }

  /** Close the handle; safe to call more than once. */
  close(): void {
    this.db.close()
  }

  readAccounts(): AppleAccount[] {
    const rows = this.db
      .prepare('SELECT Z_PK AS pk, ZNAME AS name FROM ZICCLOUDSYNCINGOBJECT WHERE ZNAME IS NOT NULL')
      .all() as Row[]
    const accounts: AppleAccount[] = []
    for (const row of rows) {
      const pk = pickNumber(row.pk)
      if (row.name !== null && pk !== null) {
        accounts.push({ pk, name: String(row.name) })
      }
    }
    return accounts
  }

  readFolders(): AppleFolder[] {
    const titleColumn = this.folderTitleColumn
    assertColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', titleColumn)
    const ownerColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZOWNER') ? 'ZOWNER' : null
    const parentColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZPARENT') ? 'ZPARENT' : null
    const deletedColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZMARKEDFORDELETION')
      ? 'ZMARKEDFORDELETION'
      : null
    const rows = this.db
      .prepare(
        `SELECT Z_PK AS pk,
                ${quote(titleColumn)} AS title,
                ${selectExpr(ownerColumn, 'accountPk')},
                ${selectExpr(parentColumn, 'parentPk')},
                ${selectExpr(deletedColumn, 'markedForDeletion')}
         FROM ZICCLOUDSYNCINGOBJECT WHERE ${quote(titleColumn)} IS NOT NULL`,
      )
      .all() as Row[]
    return rows.flatMap((row) => {
      const pk = pickNumber(row.pk)
      return pk === null
        ? []
        : [
            {
              pk,
              title: String(row.title),
              accountPk: pickNumber(row.accountPk),
              parentPk: pickNumber(row.parentPk),
              markedForDeletion: pickNumber(row.markedForDeletion) === 1,
            },
          ]
    })
  }

  readNotes(): AppleNoteRow[] {
    const columns = this.noteColumns
    assertColumn(this.db, 'ZICNOTEDATA', 'ZDATA')
    const hasNoteDataColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZNOTEDATA')
    const lockedColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZISPASSWORDPROTECTED')
      ? 'ZISPASSWORDPROTECTED'
      : null
    const deletedColumn = hasColumn(this.db, 'ZICCLOUDSYNCINGOBJECT', 'ZMARKEDFORDELETION')
      ? 'ZMARKEDFORDELETION'
      : null

    // Two documented linkages between a note row and its body row: the
    // modern `ZNOTEDATA` FK on the note row, or `ZICNOTEDATA.ZNOTE` back
    // to the note row. Prefer the FK; fall back for older stores.
    const noteDataJoin = hasNoteDataColumn
      ? 'LEFT JOIN ZICNOTEDATA d ON d.Z_PK = a.ZNOTEDATA'
      : 'LEFT JOIN ZICNOTEDATA d ON d.ZNOTE = a.Z_PK'
    const whereClause = hasNoteDataColumn
      ? `WHERE a.${quote(columns.title)} IS NOT NULL OR a.ZNOTEDATA IS NOT NULL`
      : 'WHERE d.ZDATA IS NOT NULL'

    const rows = this.db
      .prepare(
        `SELECT a.Z_PK AS pk,
                ${quote(columns.title)} AS title,
                ${quote(columns.folder)} AS folderPk,
                ${selectExpr(columns.account, 'accountPk')},
                ${selectExpr(columns.created, 'created')},
                ${selectExpr(columns.modified, 'modified')},
                ${selectExpr(lockedColumn, 'locked')},
                ${selectExpr(deletedColumn, 'markedForDeletion')},
                d.ZDATA AS data
         FROM ZICCLOUDSYNCINGOBJECT a
         ${noteDataJoin}
         ${whereClause}`,
      )
      .all() as Row[]

    return rows.map((row) => ({
      pk: pickNumber(row.pk) ?? 0,
      title: row.title === null ? null : String(row.title),
      folderPk: pickNumber(row.folderPk),
      accountPk: pickNumber(row.accountPk),
      created: coreDataDate(row.created),
      modified: coreDataDate(row.modified),
      locked: pickNumber(row.locked) === 1,
      markedForDeletion: pickNumber(row.markedForDeletion) === 1,
      data: row.data === null || row.data === undefined ? null : toBuffer(row.data),
    }))
  }
}

export interface NoteColumns {
  title: string
  folder: string
  /** Account FK column, or null when this store has none (resolve via folder ZOWNER). */
  account: string | null
  created: string | null
  modified: string | null
}

/**
 * Pick the note-metadata columns present in this store, covering the
 * version drift the reference parsers document (account FK ZACCOUNT7 on
 * iOS 16+, ZACCOUNT4 on iOS 15, ZACCOUNT3 before; creation ZCREATIONDATE3
 * after iOS 14, ZCREATIONDATE1 before).
 */
export function resolveNoteColumns(db: Database.Database): NoteColumns {
  const title = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', ['ZTITLE1', 'ZTITLE'])
  const folder = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', ['ZFOLDER'])
  const account = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', [
    'ZACCOUNT7', 'ZACCOUNT6', 'ZACCOUNT5', 'ZACCOUNT4', 'ZACCOUNT3', 'ZACCOUNT2',
  ])
  const created = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', [
    'ZCREATIONDATE3', 'ZCREATIONDATE2', 'ZCREATIONDATE1', 'ZCREATIONDATE',
  ])
  const modified = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', [
    'ZMODIFICATIONDATE1', 'ZMODIFICATIONDATE',
  ])
  if (title === null || folder === null) {
    throw new ImportCliError(
      'not a recognized Apple Notes NoteStore.sqlite (no note title/folder columns in ZICCLOUDSYNCINGOBJECT)',
      1,
      {
        hint: 'legacy IMAP-era Notes databases are not supported; import their Markdown export instead',
      },
    )
  }
  return {
    title,
    folder,
    // An absent account column is fine: the importer resolves the account
    // through the folder's ZOWNER.
    account,
    created,
    modified,
  }
}

/** The folder-name column: ZTITLE2 on modern stores, ZTITLE as a fallback. */
export function resolveFolderTitleColumn(db: Database.Database): string {
  const column = firstColumn(db, 'ZICCLOUDSYNCINGOBJECT', ['ZTITLE2', 'ZTITLE'])
  if (column === null) {
    throw new ImportCliError(
      'not a recognized Apple Notes NoteStore.sqlite (no folder title column in ZICCLOUDSYNCINGOBJECT)',
      1,
    )
  }
  return column
}

/** Verify the two tables Apple Notes note bodies require exist. */
export function assertNoteStoreTables(db: Database.Database): void {
  for (const table of ['ZICCLOUDSYNCINGOBJECT', 'ZICNOTEDATA']) {
    if (!hasTable(db, table)) {
      throw new ImportCliError(
        `${path.basename(String(db.name))} is not an iCloud-era Apple Notes NoteStore (missing table ${table})`,
        1,
      )
    }
  }
}

function hasTable(db: Database.Database, table: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as Row | undefined
  return row !== undefined
}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${quote(table)})`).all() as Row[]
  return columns.some((c) => String(c.name).toLowerCase() === column.toLowerCase())
}

function assertColumn(db: Database.Database, table: string, column: string): void {
  if (!hasColumn(db, table, column)) {
    throw new ImportCliError(`not a recognized Apple Notes NoteStore (missing column ${table}.${column})`, 1)
  }
}

function firstColumn(db: Database.Database, table: string, candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (hasColumn(db, table, candidate)) return candidate
  }
  return null
}

/** Core Data timestamp (seconds since 2001-01-01) -> Date, null when absent. */
function coreDataDate(value: unknown): Date | null {
  const seconds = pickNumber(value)
  if (seconds === null) return null
  return new Date((seconds + CORE_DATA_EPOCH_OFFSET) * 1000)
}

function pickNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toBuffer(value: unknown): Buffer {
  return Buffer.isBuffer(value) ? value : Buffer.from(value as Uint8Array)
}

function quote(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

/** Select a column that may be absent from this schema as a literal NULL. */
function selectExpr(column: string | null, alias: string): string {
  return column === null ? `NULL AS ${quote(alias)}` : `${quote(column)} AS ${quote(alias)}`
}

type Row = Record<string, unknown>

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
