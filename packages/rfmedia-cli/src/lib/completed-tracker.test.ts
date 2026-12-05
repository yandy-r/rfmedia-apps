/**
 * Tests for completed-tracker.ts granular tracking functionality.
 *
 * These tests verify that the per-path range expansion works correctly:
 * - First run with range 001-002 should complete those suffixes
 * - Second run with range 001-020 should only process 003-020
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { cleanupTempDir, createTempTestDir } from "../test-utils/filesystem.js";

import {
  getPendingSuffixes,
  loadCompletedAlbumCopiesForSource,
  recordCompletedAlbumCopy,
  initializeTracking,
  loadTrackingState,
  recordCompleted,
  buildOptionsHash,
  formatOptionsHash,
} from "./completed-tracker.js";
import {
  initializeDatabase,
  closeDatabase,
  createOperation,
  recordCompletedAlbumCopy as dbRecordCompletedAlbumCopy,
} from "./db.js";
import type { CopyRange, CopyOptions } from "../types/index.js";
import type { DbConnection } from "../types/db.js";
import type { TrackingConfig } from "../types/tracking.js";

/**
 * Reads completed suffixes for one album straight from completed_album_copies.
 *
 * ratingKey undefined returns every suffix; null or a string matches rating_key exactly.
 */
function getCompletedSuffixesForAlbum(
  db: DbConnection,
  operationId: number,
  sourcePath: string,
  albumName: string,
  ratingKey?: string | null,
): Set<string> {
  const rows =
    ratingKey === undefined
      ? (db
          .prepare(
            `SELECT suffix FROM completed_album_copies
             WHERE operation_id = ? AND source_path = ? AND album_name = ?`,
          )
          .all(operationId, sourcePath, albumName) as { suffix: string }[])
      : (db
          .prepare(
            `SELECT suffix FROM completed_album_copies
             WHERE operation_id = ? AND source_path = ? AND album_name = ? AND rating_key IS ?`,
          )
          .all(operationId, sourcePath, albumName, ratingKey) as { suffix: string }[]);
  return new Set(rows.map((r) => r.suffix));
}

describe("getPendingSuffixes", () => {
  it("should return all suffixes when none are completed", () => {
    const completedSuffixes = new Set<string>();
    const range: CopyRange = { start: 1, end: 5, padWidth: 3 };

    const pending = getPendingSuffixes(completedSuffixes, range);

    expect(pending).toEqual(["001", "002", "003", "004", "005"]);
  });

  it("should return only pending suffixes when some are completed", () => {
    const completedSuffixes = new Set<string>(["001", "002"]);
    const range: CopyRange = { start: 1, end: 5, padWidth: 3 };

    const pending = getPendingSuffixes(completedSuffixes, range);

    expect(pending).toEqual(["003", "004", "005"]);
  });

  it("should return empty array when all suffixes are completed", () => {
    const completedSuffixes = new Set<string>(["001", "002", "003", "004", "005"]);
    const range: CopyRange = { start: 1, end: 5, padWidth: 3 };

    const pending = getPendingSuffixes(completedSuffixes, range);

    expect(pending).toEqual([]);
  });

  it("should handle range expansion scenario", () => {
    // First run completed 001-002
    const completedSuffixes = new Set<string>(["001", "002"]);
    // Second run with expanded range 001-020
    const range: CopyRange = { start: 1, end: 20, padWidth: 3 };

    const pending = getPendingSuffixes(completedSuffixes, range);

    // Should only return 003-020
    expect(pending.length).toBe(18);
    expect(pending[0]).toBe("003");
    expect(pending[pending.length - 1]).toBe("020");
    expect(pending).not.toContain("001");
    expect(pending).not.toContain("002");
  });

  it("should handle different pad widths", () => {
    const completedSuffixes = new Set<string>(["01", "02"]);
    const range: CopyRange = { start: 1, end: 5, padWidth: 2 };

    const pending = getPendingSuffixes(completedSuffixes, range);

    expect(pending).toEqual(["03", "04", "05"]);
  });
});

describe("Database granular tracking", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(async () => {
    tempDir = await createTempTestDir("rfmedia-test-");
    dbPath = join(tempDir, "tracking.db");
  });

  afterEach(async () => {
    await cleanupTempDir(tempDir);
  });

  it("should record and retrieve completed album copies", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      // Create an operation
      const operationId = createOperation(db, {
        command: "copy",
        mode: "album",
        inputFile: "/test/sources.txt",
        optionsHash: "album-001-020",
        ratingKey: null,
        rangeKey: "001-020",
        convertKey: null,
      });

      // Record completed album copies
      const sourcePath = "/music/Artist";
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "002");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "001");

      // Retrieve completed suffixes for Album1
      const album1Suffixes = getCompletedSuffixesForAlbum(db, operationId, sourcePath, "Album1");
      expect(album1Suffixes.has("001")).toBe(true);
      expect(album1Suffixes.has("002")).toBe(true);
      expect(album1Suffixes.has("003")).toBe(false);

      // Retrieve completed suffixes for Album2
      const album2Suffixes = getCompletedSuffixesForAlbum(db, operationId, sourcePath, "Album2");
      expect(album2Suffixes.has("001")).toBe(true);
      expect(album2Suffixes.has("002")).toBe(false);
    } finally {
      closeDatabase(db);
    }
  });

  it("should load all completed album copies for a source", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "album",
        inputFile: "/test/sources.txt",
        optionsHash: "album-001-020",
        ratingKey: null,
        rangeKey: "001-020",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "002");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "001");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "002");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "003");

      // Load all completed copies for the source
      const completedCopies = loadCompletedAlbumCopiesForSource(db, operationId, sourcePath);

      expect(completedCopies.size).toBe(2); // 2 albums
      expect(completedCopies.get("Album1")?.size).toBe(2);
      expect(completedCopies.get("Album2")?.size).toBe(3);
    } finally {
      closeDatabase(db);
    }
  });

  it("should handle range expansion correctly", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "album",
        inputFile: "/test/sources.txt",
        optionsHash: "album-001-020",
        ratingKey: null,
        rangeKey: "001-020",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";

      // Simulate first run with range 001-002
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "002");

      // Load completed copies
      const completedCopies = loadCompletedAlbumCopiesForSource(db, operationId, sourcePath);
      const album1Completed = completedCopies.get("Album1") ?? new Set<string>();

      // Check pending suffixes for expanded range 001-020
      const expandedRange: CopyRange = { start: 1, end: 20, padWidth: 3 };
      const pending = getPendingSuffixes(album1Completed, expandedRange);

      // Should only have 003-020 pending
      expect(pending.length).toBe(18);
      expect(pending).not.toContain("001");
      expect(pending).not.toContain("002");
      expect(pending[0]).toBe("003");
    } finally {
      closeDatabase(db);
    }
  });
});

describe("buildOptionsHash", () => {
  it("should build hash for album mode with range", () => {
    const options: CopyOptions = {
      mode: { type: "album", range: { start: 1, end: 10, padWidth: 3 } },
      albumOnly: false,
      hardlink: false,
      force: false,
      dryRun: false,
      workers: 4,
    };

    const hash = buildOptionsHash(options);
    const formatted = formatOptionsHash(hash);

    expect(formatted).toBe("album-001-010");
  });

  it("should build hash for filter mode with rating", () => {
    const options: CopyOptions = {
      mode: {
        type: "filter",
        rating: {
          minRating: 80,
          outputFolder: "liked",
          preserveStructure: false,
        },
      },
      albumOnly: false,
      hardlink: false,
      force: false,
      dryRun: false,
      workers: 4,
    };

    const hash = buildOptionsHash(options);
    const formatted = formatOptionsHash(hash);

    expect(formatted).toBe("filter-r80");
  });

  it("should include convert key when present", () => {
    const options: CopyOptions = {
      mode: { type: "album", range: { start: 1, end: 5, padWidth: 3 } },
      albumOnly: false,
      hardlink: false,
      force: false,
      dryRun: false,
      workers: 4,
      convertFormat: "mp3",
    };

    const hash = buildOptionsHash(options);
    const formatted = formatOptionsHash(hash);

    expect(formatted).toBe("album-001-005-mp3");
  });
});

describe("Rating-aware granular tracking", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(async () => {
    tempDir = await createTempTestDir("rfmedia-rating-test-");
    dbPath = join(tempDir, "tracking.db");
  });

  afterEach(async () => {
    await cleanupTempDir(tempDir);
  });

  it("should record album copies with rating key", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "filter",
        inputFile: "/test/sources.txt",
        optionsHash: "filter-r50-001-010",
        ratingKey: "r50",
        rangeKey: "001-010",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";

      // Record copies with rating key r50
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "002", "r50");

      // Verify they were recorded with rating key
      const suffixes = getCompletedSuffixesForAlbum(db, operationId, sourcePath, "Album1", "r50");
      expect(suffixes.has("001")).toBe(true);
      expect(suffixes.has("002")).toBe(true);
    } finally {
      closeDatabase(db);
    }
  });

  it("should track different rating filters separately", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "filter",
        inputFile: "/test/sources.txt",
        optionsHash: "filter-001-010",
        ratingKey: null,
        rangeKey: "001-010",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";
      const albumName = "Album1";

      // Record copies with different rating keys
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "001", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "002", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "001", "r80");

      // Query with r50 filter - should get 001, 002
      const r50Suffixes = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        "r50",
      );
      expect(r50Suffixes.size).toBe(2);
      expect(r50Suffixes.has("001")).toBe(true);
      expect(r50Suffixes.has("002")).toBe(true);

      // Query with r80 filter - should only get 001
      const r80Suffixes = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        "r80",
      );
      expect(r80Suffixes.size).toBe(1);
      expect(r80Suffixes.has("001")).toBe(true);
      expect(r80Suffixes.has("002")).toBe(false);

      // Query without filter (undefined) - should get all 3 entries (but unique suffixes)
      const allSuffixes = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        undefined,
      );
      expect(allSuffixes.size).toBe(2); // 001 and 002 (unique suffixes)
    } finally {
      closeDatabase(db);
    }
  });

  it("should allow re-processing album with different rating filter", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "filter",
        inputFile: "/test/sources.txt",
        optionsHash: "filter-001-010",
        ratingKey: null,
        rangeKey: "001-010",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";
      const albumName = "Album1";
      const range: CopyRange = { start: 1, end: 5, padWidth: 3 };

      // First run with r50 filter - complete all suffixes
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "001", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "002", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "003", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "004", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "005", "r50");

      // Check pending for r50 - should be empty (all done)
      const r50Completed = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        "r50",
      );
      const r50Pending = getPendingSuffixes(r50Completed, range);
      expect(r50Pending.length).toBe(0);

      // Check pending for r80 - should have all suffixes pending (different filter)
      const r80Completed = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        "r80",
      );
      const r80Pending = getPendingSuffixes(r80Completed, range);
      expect(r80Pending.length).toBe(5);
      expect(r80Pending).toEqual(["001", "002", "003", "004", "005"]);
    } finally {
      closeDatabase(db);
    }
  });

  it("should track null rating key separately from non-null keys", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "album",
        inputFile: "/test/sources.txt",
        optionsHash: "album-001-010",
        ratingKey: null,
        rangeKey: "001-010",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";
      const albumName = "Album1";

      // Record copies with no rating filter (null)
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "001", null);
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "002", null);

      // Record copy with s3 filter
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, albumName, "001", "s3");

      // Query with null filter - should get 001, 002
      const nullSuffixes = getCompletedSuffixesForAlbum(
        db,
        operationId,
        sourcePath,
        albumName,
        null,
      );
      expect(nullSuffixes.size).toBe(2);
      expect(nullSuffixes.has("001")).toBe(true);
      expect(nullSuffixes.has("002")).toBe(true);

      // Query with s3 filter - should only get 001
      const s3Suffixes = getCompletedSuffixesForAlbum(db, operationId, sourcePath, albumName, "s3");
      expect(s3Suffixes.size).toBe(1);
      expect(s3Suffixes.has("001")).toBe(true);
    } finally {
      closeDatabase(db);
    }
  });

  it("should load completed album copies filtered by rating key", async () => {
    const db = await initializeDatabase(dbPath);

    try {
      const operationId = createOperation(db, {
        command: "copy",
        mode: "filter",
        inputFile: "/test/sources.txt",
        optionsHash: "filter-001-010",
        ratingKey: null,
        rangeKey: "001-010",
        convertKey: null,
      });

      const sourcePath = "/music/Artist";

      // Record copies with different rating keys across multiple albums
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "002", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "001", "r50");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album1", "001", "r80");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "001", "r80");
      dbRecordCompletedAlbumCopy(db, operationId, sourcePath, "Album2", "002", "r80");

      // Load with r50 filter
      const r50Copies = loadCompletedAlbumCopiesForSource(db, operationId, sourcePath, "r50");
      expect(r50Copies.size).toBe(2); // Album1 and Album2
      expect(r50Copies.get("Album1")?.size).toBe(2); // 001, 002
      expect(r50Copies.get("Album2")?.size).toBe(1); // 001

      // Load with r80 filter
      const r80Copies = loadCompletedAlbumCopiesForSource(db, operationId, sourcePath, "r80");
      expect(r80Copies.size).toBe(2); // Album1 and Album2
      expect(r80Copies.get("Album1")?.size).toBe(1); // 001
      expect(r80Copies.get("Album2")?.size).toBe(2); // 001, 002

      // Load without filter (all copies)
      const allCopies = loadCompletedAlbumCopiesForSource(db, operationId, sourcePath, undefined);
      expect(allCopies.size).toBe(2);
      // Album1 has unique suffixes 001, 002 across both ratings
      expect(allCopies.get("Album1")?.size).toBe(2);
      // Album2 has unique suffixes 001, 002 across both ratings
      expect(allCopies.get("Album2")?.size).toBe(2);
    } finally {
      closeDatabase(db);
    }
  });
});

describe("SQLite tracking state", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(async () => {
    tempDir = await createTempTestDir("rfmedia-routing-test-");
    dbPath = join(tempDir, "tracking.db");
  });

  afterEach(async () => {
    await cleanupTempDir(tempDir);
  });

  describe("loadTrackingState", () => {
    it("should load from database when config has db and operationId", async () => {
      const db = await initializeDatabase(dbPath);

      try {
        const operationId = createOperation(db, {
          command: "copy",
          mode: "album",
          inputFile: "/test/sources.txt",
          optionsHash: "album-001-010",
          ratingKey: null,
          rangeKey: "001-010",
          convertKey: null,
        });

        // Import database functions
        const { recordCompleted: dbRecordCompleted, recordFailed: dbRecordFailed } =
          await import("./db.js");

        // Record some sources
        dbRecordCompleted(db, operationId, "/music/Artist1");
        dbRecordCompleted(db, operationId, "/music/Artist2");
        dbRecordFailed(db, operationId, "/music/Artist3", "Test error");

        const config: TrackingConfig = {
          db,
          operationId,
        };

        const { loadTrackingState } = await import("./completed-tracker.js");
        const state = await loadTrackingState(config);

        // Should load from database
        expect(state.completed.size).toBe(2);
        expect(state.failed.size).toBe(1);
        expect(state.completed.has("/music/Artist1")).toBe(true);
        expect(state.completed.has("/music/Artist2")).toBe(true);
        expect(state.failed.has("/music/Artist3")).toBe(true);
      } finally {
        closeDatabase(db);
      }
    });

    it("should return empty state for database mode with empty operation", async () => {
      const db = await initializeDatabase(dbPath);

      try {
        const operationId = createOperation(db, {
          command: "copy",
          mode: "album",
          inputFile: "/test/sources.txt",
          optionsHash: "album-001-010",
          ratingKey: null,
          rangeKey: "001-010",
          convertKey: null,
        });

        // Don't record any sources

        const config: TrackingConfig = {
          db,
          operationId,
        };

        const { loadTrackingState } = await import("./completed-tracker.js");
        const state = await loadTrackingState(config);

        // Should return empty sets
        expect(state.completed.size).toBe(0);
        expect(state.failed.size).toBe(0);
      } finally {
        closeDatabase(db);
      }
    });
  });

  describe("recordCompleted", () => {
    it("should insert into database when config has db and operationId", async () => {
      const db = await initializeDatabase(dbPath);

      try {
        const operationId = createOperation(db, {
          command: "copy",
          mode: "album",
          inputFile: "/test/sources.txt",
          optionsHash: "album-001-010",
          ratingKey: null,
          rangeKey: "001-010",
          convertKey: null,
        });

        const config: TrackingConfig = {
          db,
          operationId,
        };

        const { recordCompleted } = await import("./completed-tracker.js");
        await recordCompleted(config, "/music/Artist1");

        // Verify it was written to database
        const { getCompletedSources } = await import("./db.js");
        const completed = getCompletedSources(db, operationId);
        expect(completed).toContain("/music/Artist1");
      } finally {
        closeDatabase(db);
      }
    });
  });

  describe("recordFailed", () => {
    it("should insert into database when config has db and operationId", async () => {
      const db = await initializeDatabase(dbPath);

      try {
        const operationId = createOperation(db, {
          command: "copy",
          mode: "album",
          inputFile: "/test/sources.txt",
          optionsHash: "album-001-010",
          ratingKey: null,
          rangeKey: "001-010",
          convertKey: null,
        });

        const config: TrackingConfig = {
          db,
          operationId,
        };

        const { recordFailed } = await import("./completed-tracker.js");
        await recordFailed(config, "/music/Artist1", "Test error message");

        // Verify it was written to database
        const { getFailedSources } = await import("./db.js");
        const failed = getFailedSources(db, operationId);
        expect(failed.length).toBe(1);
        expect(failed[0]?.source_path).toBe("/music/Artist1");
        expect(failed[0]?.error_message).toBe("Test error message");
      } finally {
        closeDatabase(db);
      }
    });
  });
});

describe("SQLite tracking initialization", () => {
  it("resumes and resets SQLite operations without changing prior sidecars", async () => {
    const tempDir = await createTempTestDir("rfmedia-tracking-initialize-");
    const db = await initializeDatabase(join(tempDir, "tracking.db"));
    try {
      const inputFile = join(tempDir, "sources.txt");
      const oldCompleted = join(tempDir, "sources.completed.album-001-010.txt");
      const oldFailed = join(tempDir, "sources.failed.album-001-010.txt");
      const completedContents = "/synthetic/from-old-list\n";
      const failedContents = "/synthetic/failed-from-old-list\n# Error: Previous failure\n";
      await writeFile(oldCompleted, completedContents);
      await writeFile(oldFailed, failedContents);
      const options: CopyOptions = {
        mode: { type: "album", range: { start: 1, end: 10, padWidth: 3 } },
        albumOnly: false,
        hardlink: false,
        force: false,
        dryRun: false,
        workers: 1,
      };

      const first = initializeTracking(db, inputFile, options);
      expect(loadTrackingState(first)).toEqual({ completed: new Set(), failed: new Set() });
      recordCompleted(first, "/synthetic/new-completion");
      const resumed = initializeTracking(db, inputFile, options);
      expect(resumed.operationId).toBe(first.operationId);
      expect(loadTrackingState(resumed).completed).toEqual(new Set(["/synthetic/new-completion"]));

      const reset = initializeTracking(db, inputFile, { ...options, resetCompleted: true });
      expect(reset.operationId).not.toBe(first.operationId);
      expect(loadTrackingState(reset).completed.size).toBe(0);
      await expect(readFile(oldCompleted, "utf8")).resolves.toBe(completedContents);
      await expect(readFile(oldFailed, "utf8")).resolves.toBe(failedContents);
    } finally {
      closeDatabase(db);
      await cleanupTempDir(tempDir);
    }
  });
});
