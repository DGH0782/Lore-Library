import Database from 'better-sqlite3';
export declare const SCHEMA_VERSION = 1;
export declare const DEFAULT_PROJECT_ID = "default";
export declare const DEFAULT_PROJECT_NAME = "Default Project";
type SqliteDatabase = InstanceType<typeof Database>;
/**
 * Initialise or upgrade a database to the current schema. Each migration runs
 * in its own IMMEDIATE transaction together with the PRAGMA user_version bump,
 * so a failed/restarted upgrade leaves the previous schema and data intact.
 * Foreign key enforcement is left enabled afterwards.
 */
export declare function initializeDatabase(database: SqliteDatabase): void;
export declare const db: SqliteDatabase;
export {};
