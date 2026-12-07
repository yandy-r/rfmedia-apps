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
export const CURRENT_SCHEMA_VERSION = 11;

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

  // Every table and index added in versions 4-11 is created by schema.sql with
  // CREATE ... IF NOT EXISTS, so only the version 9 column needs an ALTER.
  if (currentVersion < 9) {
    const columns = db.prepare("PRAGMA table_info(inventory)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "content_hash")) {
      db.prepare("ALTER TABLE inventory ADD COLUMN content_hash TEXT").run();
    }
  }

  db.prepare("UPDATE metadata SET value = ? WHERE key = 'schema_version'").run(
    String(CURRENT_SCHEMA_VERSION),
  );
  logDebug(`Database schema upgraded to version ${CURRENT_SCHEMA_VERSION}`);
}
