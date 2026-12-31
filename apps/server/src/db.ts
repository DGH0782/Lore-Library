import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const SCHEMA_VERSION = 1;
export const DEFAULT_PROJECT_ID = 'default';
export const DEFAULT_PROJECT_NAME = 'Default Project';

type SqliteDatabase = InstanceType<typeof Database>;

const PROJECT_SCOPED_TABLES = [
  'entries',
  'terminology',
  'module_settings',
  'entry_links',
  'revisions',
] as const;

interface ForeignKeyViolation {
  table: string;
  rowid: number;
  parent: string;
  fkid: number;
}

function tableExists(database: SqliteDatabase, tableName: string): boolean {
  return (
    database
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(tableName) !== undefined
  );
}

function getUserVersion(database: SqliteDatabase): number {
  return Number(database.pragma('user_version', { simple: true }));
}

/**
 * Revisions used AUTOINCREMENT before the project migration. Rebuilding the
 * table can reset sqlite_sequence to the highest surviving id, which would
 * allow previously deleted revision ids to be reused. Read the old sequence
 * before the old table is dropped so it can be restored exactly.
 */
function getRevisionSequence(database: SqliteDatabase): number {
  if (!tableExists(database, 'revisions')) return 0;

  const sequenceRow = tableExists(database, 'sqlite_sequence')
    ? (database
        .prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'revisions'`)
        .get() as { seq?: number } | undefined)
    : undefined;
  const maxRow = database
    .prepare(`SELECT COALESCE(MAX(id), 0) AS maxId FROM revisions`)
    .get() as { maxId: number };

  return Math.max(Number(sequenceRow?.seq ?? 0), Number(maxRow.maxId ?? 0));
}

/**
 * Version 1 introduces projects and scopes every existing table by project_id.
 * All legacy rows are assigned to the "default" project; ids, timestamps and
 * raw revision snapshots are copied verbatim. Existing revision rows are kept
 * even when their entry no longer exists, matching the V0.1 behaviour where
 * revisions intentionally outlived entries.
 */
function migrateToVersion1(database: SqliteDatabase): void {
  const now = new Date().toISOString();

  database.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brief TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  database
    .prepare(
      `INSERT OR IGNORE INTO projects(id, name, brief, created_at, updated_at)
       VALUES (?, ?, '', ?, ?)`
    )
    .run(DEFAULT_PROJECT_ID, DEFAULT_PROJECT_NAME, now, now);

  const revisionSequence = getRevisionSequence(database);

  // Build every project-scoped table under a temporary name. Foreign keys point
  // at the final table names, which exist again before this transaction ends.
  database.exec(`
    CREATE TABLE entries__new (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'draft',
      summary TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, id)
    );

    CREATE TABLE terminology__new (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      term TEXT NOT NULL,
      definition TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '[]',
      related_entry_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, id),
      UNIQUE (project_id, term)
    );

    CREATE TABLE module_settings__new (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      module_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (project_id, module_id)
    );

    CREATE TABLE entry_links__new (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT 'related',
      PRIMARY KEY (project_id, source_id, target_id, relation),
      FOREIGN KEY (project_id, source_id) REFERENCES entries(project_id, id) ON DELETE CASCADE,
      FOREIGN KEY (project_id, target_id) REFERENCES entries(project_id, id) ON DELETE CASCADE
    );

    CREATE TABLE revisions__new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      entry_id TEXT NOT NULL,
      snapshot TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Copy known V0.1 column layouts. Missing legacy tables are simply created
  // empty, which also makes a fresh database go through the same path.
  if (tableExists(database, 'entries')) {
    database
      .prepare(
        `INSERT INTO entries__new
           (project_id, id, title, category, status, summary, content, tags, created_at, updated_at)
         SELECT ?, id, title, category, status, summary, content, tags, created_at, updated_at
         FROM entries`
      )
      .run(DEFAULT_PROJECT_ID);
  }

  if (tableExists(database, 'terminology')) {
    database
      .prepare(
        `INSERT INTO terminology__new
           (project_id, id, term, definition, aliases, related_entry_ids, created_at, updated_at)
         SELECT ?, id, term, definition, aliases, related_entry_ids, created_at, updated_at
         FROM terminology`
      )
      .run(DEFAULT_PROJECT_ID);
  }

  if (tableExists(database, 'module_settings')) {
    database
      .prepare(
        `INSERT INTO module_settings__new (project_id, module_id, enabled)
         SELECT ?, module_id, enabled FROM module_settings`
      )
      .run(DEFAULT_PROJECT_ID);
  }

  if (tableExists(database, 'entry_links')) {
    database
      .prepare(
        `INSERT INTO entry_links__new (project_id, source_id, target_id, relation)
         SELECT ?, source_id, target_id, relation FROM entry_links`
      )
      .run(DEFAULT_PROJECT_ID);
  }

  if (tableExists(database, 'revisions')) {
    database
      .prepare(
        `INSERT INTO revisions__new (id, project_id, entry_id, snapshot, created_at)
         SELECT id, ?, entry_id, snapshot, created_at FROM revisions`
      )
      .run(DEFAULT_PROJECT_ID);
  }

  for (const table of PROJECT_SCOPED_TABLES) {
    if (tableExists(database, table)) database.exec(`DROP TABLE "${table}"`);
  }
  for (const table of PROJECT_SCOPED_TABLES) {
    database.exec(`ALTER TABLE "${table}__new" RENAME TO "${table}"`);
  }

  // Preserve the AUTOINCREMENT high-water mark across the table rebuild.
  if (revisionSequence > 0) {
    database.prepare(`DELETE FROM sqlite_sequence WHERE name = 'revisions'`).run();
    database
      .prepare(`INSERT INTO sqlite_sequence(name, seq) VALUES ('revisions', ?)`)
      .run(revisionSequence);
  }

  database.exec(`
    CREATE INDEX idx_entries_project_updated ON entries(project_id, updated_at DESC);
    CREATE INDEX idx_entries_project_category ON entries(project_id, category);
    CREATE INDEX idx_entry_links_project_target ON entry_links(project_id, target_id);
    CREATE INDEX idx_revisions_project_entry ON revisions(project_id, entry_id, created_at);
  `);
}

interface Migration {
  version: number;
  up: (database: SqliteDatabase) => void;
}

const migrations: readonly Migration[] = [{ version: 1, up: migrateToVersion1 }];

/**
 * Initialise or upgrade a database to the current schema. Each migration runs
 * in its own IMMEDIATE transaction together with the PRAGMA user_version bump,
 * so a failed/restarted upgrade leaves the previous schema and data intact.
 * Foreign key enforcement is left enabled afterwards.
 */
export function initializeDatabase(database: SqliteDatabase): void {
  if (database.inTransaction) {
    throw new Error('initializeDatabase() must not be called inside an active transaction');
  }

  const startingVersion = getUserVersion(database);
  if (startingVersion > SCHEMA_VERSION) {
    throw new Error(
      `Database schema version ${startingVersion} is newer than this server supports (${SCHEMA_VERSION})`
    );
  }

  for (const migration of migrations) {
    if (getUserVersion(database) >= migration.version) continue;

    // PRAGMA foreign_keys cannot be changed inside a transaction. It must be
    // disabled while legacy tables are rebuilt so DROP TABLE cannot cascade.
    database.pragma('foreign_keys = OFF');
    try {
      const apply = database.transaction(() => {
        // Another connection may have completed the upgrade while this one
        // waited for the write lock.
        if (getUserVersion(database) >= migration.version) return;

        migration.up(database);

        const violations = database.pragma(
          'foreign_key_check'
        ) as ForeignKeyViolation[];
        if (violations.length > 0) {
          const sample = violations
            .slice(0, 5)
            .map((violation) => `${violation.table} row ${violation.rowid} -> ${violation.parent}`)
            .join('; ');
          throw new Error(
            `Migration ${migration.version} left ${violations.length} foreign key violation(s): ${sample}`
          );
        }

        database.pragma(`user_version = ${migration.version}`);
      });
      apply.immediate();
    } finally {
      database.pragma('foreign_keys = ON');
    }
  }

  const finalVersion = getUserVersion(database);
  if (finalVersion !== SCHEMA_VERSION) {
    throw new Error(`Database schema is at version ${finalVersion}, expected ${SCHEMA_VERSION}`);
  }

  database.pragma('foreign_keys = ON');
}

const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '../../data');
fs.mkdirSync(dataDir, { recursive: true });
export const db: SqliteDatabase = new Database(path.join(dataDir, 'lore-archive.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
initializeDatabase(db);
