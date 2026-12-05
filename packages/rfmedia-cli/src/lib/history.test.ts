import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { executeUndo } from "../actions/undo.js";
import { cleanupTempDir, createTempTestDir } from "../test-utils/filesystem.js";
import type { DbConnection } from "../types/db.js";
import { closeDatabase, initializeDatabase } from "./db.js";
import { createHistorySession, listSessions, loadSession } from "./history.js";

describe("SQLite history", () => {
  let directory: string;
  let db: DbConnection;

  beforeEach(async () => {
    directory = await createTempTestDir("rfmedia-sqlite-history-");
    db = await initializeDatabase(join(directory, "history.db"));
  });

  afterEach(async () => {
    closeDatabase(db);
    await cleanupTempDir(directory);
  });

  it("reopens recorded history for undo and leaves old history files intact", async () => {
    const destDirectory = join(directory, "destination");
    const destination = join(destDirectory, "track.flac");
    const oldHistory = join(directory, "previous-history.jsonl");
    const sentinel = '{"_header":true}\n';
    await mkdir(destDirectory);
    await writeFile(destination, "synthetic media");
    await writeFile(oldHistory, sentinel);

    const recorder = createHistorySession("copy", db);
    await recorder.recordMkdir(destDirectory, true);
    await recorder.recordCopy(join(directory, "source.flac"), destination);
    await recorder.close();

    expect(listSessions(db, { status: "pending" }).map((session) => session.id)).toEqual([
      recorder.getId(),
    ]);

    const result = await executeUndo(
      { last: 1, session: recorder.getId(), force: true, dryRun: false, list: false },
      db,
    );
    expect(result.totalUndone).toBe(2);
    expect(loadSession(db, recorder.getId()).header.status).toBe("undone");
    await expect(readFile(destination)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(oldHistory, "utf8")).resolves.toBe(sentinel);
  });

  it("keeps back-to-back sessions for the same command distinct", async () => {
    const first = createHistorySession("clean", db);
    const second = createHistorySession("clean", db);
    await first.recordRemove("/synthetic/empty-album");
    await first.close();
    await second.close();

    expect(first.getId()).not.toBe(second.getId());
    expect(loadSession(db, first.getId()).entries).toHaveLength(1);
    expect(loadSession(db, second.getId()).entries).toHaveLength(0);
  });
});
