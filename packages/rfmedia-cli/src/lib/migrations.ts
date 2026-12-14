/**
 * Database migration system for rfmedia CLI.
 * Handles schema version upgrades.
 */

import type { DbConnection } from "../types/db.js";
import { getCurrentSchemaVersion } from "./db.js";
import { logDebug } from "./logger.js";

/**
 * Current schema version.
 */
export const CURRENT_SCHEMA_VERSION = 12;

/**
 * Queue tables dropped in schema version 12, children before parents.
 */
export const LEGACY_QUEUE_TABLES = [
  "queue_job_selected_items",
  "queue_job_selections",
  "queue_job_sources",
  "queue_jobs",
] as const;

/**
 * Runs any pending migrations on the database.
 *
 * @param db - Database connection
 */
export async function runMigrations(db: DbConnection): Promise<void> {
  const currentVersion = getCurrentSchemaVersion(db);

  if (currentVersion === CURRENT_SCHEMA_VERSION) {
    logDebug(`Database schema is up to date (version ${currentVersion})`);
    return;
  }

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Database schema version ${currentVersion} is newer than supported version ${CURRENT_SCHEMA_VERSION}. ` +
        "Please upgrade rfmedia CLI.",
    );
  }

  logDebug(`Database schema needs upgrade: ${currentVersion} -> ${CURRENT_SCHEMA_VERSION}`);

  // Every table and index added in versions 5-11 is created by schema.sql with
  // CREATE ... IF NOT EXISTS, so only the version 9 column needs an ALTER.
  if (currentVersion < 9) {
    const columns = db.prepare("PRAGMA table_info(inventory)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "content_hash")) {
      db.prepare("ALTER TABLE inventory ADD COLUMN content_hash TEXT").run();
    }
  }

  // Version 12 drops the queue tables left behind by the removed
  // `rfmedia queue` command. Children go first so no foreign key is left
  // pointing at a dropped parent; their indexes are dropped with them.
  if (currentVersion < 12) {
    for (const table of LEGACY_QUEUE_TABLES) {
      db.prepare(`DROP TABLE IF EXISTS ${table}`).run();
    }
  }

  db.prepare("UPDATE metadata SET value = ? WHERE key = 'schema_version'").run(
    String(CURRENT_SCHEMA_VERSION),
  );
  logDebug(`Database schema upgraded to version ${CURRENT_SCHEMA_VERSION}`);
}
