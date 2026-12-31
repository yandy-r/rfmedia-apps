import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  logInfo: vi.fn(),
  logDebug: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
  logSuccess: vi.fn(),
  formatDryRun: vi.fn((message: string) => `[DRY-RUN] ${message}`),
  isJsonMode: vi.fn(() => false),
  createHistorySession: vi.fn(),
  isHistoryEnabled: vi.fn(() => false),
  initializeDatabase: vi.fn(),
  closeDatabase: vi.fn(),
  createOperation: vi.fn(() => 42),
  updateOperationStatus: vi.fn(),
  updateOperationCounts: vi.fn(),
  getLoadedConfig: vi.fn(() => ({})),
  resolveUndoDatabasePath: vi.fn(() => "/tmp/unused-delete-execution.db"),
  resolveOptionalScanAdapter: vi.fn(),
  scanTrigger: vi.fn(),
}));

vi.mock("../lib/logger.js", () => ({
  logInfo: mocks.logInfo,
  logDebug: mocks.logDebug,
  logWarn: mocks.logWarn,
  logError: mocks.logError,
  logSuccess: mocks.logSuccess,
  formatDryRun: mocks.formatDryRun,
  isJsonMode: mocks.isJsonMode,
}));

vi.mock("../lib/history.js", () => ({
  createHistorySession: mocks.createHistorySession,
  isHistoryEnabled: mocks.isHistoryEnabled,
}));

vi.mock("../lib/db.js", () => ({
  initializeDatabase: mocks.initializeDatabase,
  closeDatabase: mocks.closeDatabase,
  createOperation: mocks.createOperation,
  updateOperationStatus: mocks.updateOperationStatus,
  updateOperationCounts: mocks.updateOperationCounts,
}));

vi.mock("../lib/loaded-config.js", () => ({
  getLoadedConfig: mocks.getLoadedConfig,
}));

vi.mock("../lib/config.js", () => ({
  resolveUndoDatabasePath: mocks.resolveUndoDatabasePath,
}));

vi.mock("../lib/adapters/action-helpers.js", () => ({
  resolveOptionalScanAdapter: mocks.resolveOptionalScanAdapter,
}));

import type { HistoryRecorder } from "../lib/history.js";
import type { DbConnection } from "../types/db.js";
import type { DeleteOptions, DeleteResult, PathEntry } from "../types/index.js";
import { clearMocksPreservingImplementations } from "../test-utils/mock-lifecycle.js";
import {
  deleteDirectory,
  executeDeleteWithFileInput,
  filterSuffixesToDelete,
  type DeleteExecutionTail,
} from "./delete-execution.js";
import { pathExists } from "../lib/filesystem.js";

describe("shared delete execution", () => {
  let tempDir: string;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    clearMocksPreservingImplementations();
    tempDir = await mkdtemp(path.join(tmpdir(), "rfmedia-delete-execution-test-"));
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    mocks.isHistoryEnabled.mockReturnValue(false);
    mocks.initializeDatabase.mockResolvedValue({} as DbConnection);
    mocks.createOperation.mockReturnValue(42);
    mocks.scanTrigger.mockResolvedValue({ success: true, message: "scan queued" });
    mocks.resolveOptionalScanAdapter.mockReturnValue({
      adapter: { capabilities: { scan: true }, scan: { trigger: mocks.scanTrigger } },
      scanPerSource: false,
      libraryName: "Music",
    });
  });

  afterEach(async () => {
    consoleErrorSpy.mockRestore();
    await rm(tempDir, { recursive: true, force: true });
  });

  function createOptions(overrides: Partial<DeleteOptions> = {}): DeleteOptions {
    return {
      mode: { type: "album", range: undefined },
      albumOnly: false,
      force: true,
      dryRun: false,
      workers: 1,
      useTrash: false,
      keepTracking: true,
      ...overrides,
    };
  }

  function resultFor(source: string, deleted: number): DeleteResult {
    return { source, deleted, skipped: 0, trackingRemoved: 0, failed: [] };
  }

  function tailFor(
    executeSource: DeleteExecutionTail["executeSource"],
    overrides: Partial<DeleteExecutionTail> = {},
  ): DeleteExecutionTail {
    return {
      operationMode: "album",
      optionsHash: "delete-album-all",
      buildPerSourceOptions: () => createOptions(),
      executeSource,
      ...overrides,
    };
  }

  it("filters suffixes by selection, count, cliRange, configRange, or all", () => {
    const suffixes = [5, 4, 3, 2, 1].map((suffixNum) => ({
      suffixNum,
      path: path.join(tempDir, `Album-${String(suffixNum).padStart(3, "0")}`),
    }));

    expect(
      filterSuffixesToDelete(suffixes, "src", createOptions()).map((s) => s.suffixNum),
    ).toEqual([5, 4, 3, 2, 1]);
    expect(
      filterSuffixesToDelete(suffixes, "src", createOptions({ count: 2 })).map((s) => s.suffixNum),
    ).toEqual([5, 4]);
    expect(
      filterSuffixesToDelete(
        suffixes,
        "src",
        createOptions({
          cliRange: { start: 2, end: 4, padWidth: 3 },
          configRange: { start: 1, end: 2, padWidth: 3 },
        }),
      ).map((s) => s.suffixNum),
    ).toEqual([4, 3, 2]);
    expect(
      filterSuffixesToDelete(
        suffixes,
        "src",
        createOptions({ configRange: { start: 1, end: 2, padWidth: 3 } }),
      ).map((s) => s.suffixNum),
    ).toEqual([2, 1]);

    const selection = {
      selectedSources: ["src"],
      sourceSelections: new Map([
        ["src", { sourcePath: "src", selectedSuffixes: [suffixes[3]!.path] }],
      ]),
    };
    expect(
      filterSuffixesToDelete(suffixes, "src", createOptions({ count: 2, selection })).map(
        (s) => s.suffixNum,
      ),
    ).toEqual([2]);
  });

  it("deleteDirectory leaves the directory in dry-run (delete and trash) and removes it otherwise with history recording", async () => {
    const target = path.join(tempDir, "Album-001");
    await mkdir(target);
    await writeFile(path.join(target, "track.flac"), "dummy");

    const recordRemove = vi.fn().mockResolvedValue(undefined);
    const recordTrash = vi.fn().mockResolvedValue(undefined);
    const recorder = {
      recordRemove,
      recordTrash,
    } as unknown as HistoryRecorder;

    await expect(deleteDirectory(target, false, recorder, true)).resolves.toEqual({
      success: true,
    });
    await expect(deleteDirectory(target, true, recorder, true)).resolves.toEqual({
      success: true,
    });
    expect(await pathExists(target)).toBe(true);
    expect(recordRemove).not.toHaveBeenCalled();
    expect(recordTrash).not.toHaveBeenCalled();
    expect(mocks.formatDryRun).toHaveBeenCalledWith(`delete: ${target}`);
    expect(mocks.formatDryRun).toHaveBeenCalledWith(`trash: ${target}`);

    await expect(deleteDirectory(target, false, recorder)).resolves.toEqual({ success: true });
    expect(await pathExists(target)).toBe(false);
    expect(recordRemove).toHaveBeenCalledWith(target);
  });

  it("aggregates per-source results and applies per-source options", async () => {
    const seen: string[] = [];
    const tail = tailFor(
      async (source, _destination, entryOptions) => {
        seen.push(`${source}:${entryOptions.count ?? "all"}`);
        return resultFor(source, 2);
      },
      {
        buildPerSourceOptions: (entry: PathEntry) => createOptions({ count: entry.count }),
      },
    );

    const result = await executeDeleteWithFileInput(
      undefined,
      tempDir,
      createOptions({ cliSourceEntries: [{ path: "ArtistA", count: 1 }, { path: "ArtistB" }] }),
      tail,
    );

    expect(seen).toEqual(["ArtistA:1", "ArtistB:all"]);
    expect(result.deleted).toBe(4);
    expect(result.failed).toEqual([]);
    expect(mocks.scanTrigger).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith("Delete Summary");
  });

  it("does not run the preview under --force or --dry-run, and honours a declined preview without opening db or triggering scan", async () => {
    const executeSource = vi.fn(async (source: string) => resultFor(source, 1));
    const preview = vi.fn(async () => false);
    const tail = tailFor(executeSource, { preview });

    const declined = await executeDeleteWithFileInput(
      "ArtistA",
      tempDir,
      createOptions({ force: false, keepTracking: false }),
      tail,
    );
    expect(preview).toHaveBeenCalledTimes(1);
    expect(executeSource).not.toHaveBeenCalled();
    expect(mocks.initializeDatabase).not.toHaveBeenCalled();
    expect(mocks.scanTrigger).not.toHaveBeenCalled();
    expect(declined.deleted).toBe(0);

    await executeDeleteWithFileInput("ArtistA", tempDir, createOptions({ force: true }), tail);
    await executeDeleteWithFileInput(
      "ArtistA",
      tempDir,
      createOptions({ force: false, dryRun: true, keepTracking: false }),
      tail,
    );
    expect(preview).toHaveBeenCalledTimes(1);
    expect(executeSource).toHaveBeenCalledTimes(2);
    expect(mocks.initializeDatabase).not.toHaveBeenCalled();
    expect(mocks.scanTrigger).toHaveBeenCalledTimes(1);
    expect(mocks.formatDryRun).toHaveBeenCalledWith("trigger Plex scan: Music");
  });

  it("manages tracking operation and history session lifecycle, including partial and failed statuses", async () => {
    const fakeDb = { tag: "fake-db" } as unknown as DbConnection;
    const closeRecorder = vi.fn().mockResolvedValue(undefined);
    const fakeRecorder = {
      getId: () => "hist-1",
      getOperationCount: () => 2,
      close: closeRecorder,
    } as unknown as HistoryRecorder;

    mocks.isHistoryEnabled.mockReturnValue(true);
    mocks.initializeDatabase.mockResolvedValue(fakeDb);
    mocks.createHistorySession.mockResolvedValue(fakeRecorder);

    const dbPath = path.join(tempDir, "tracking.db");
    const tail = tailFor(
      async (source, _dest, _opts, recorder, db) => {
        expect(recorder).toBe(fakeRecorder);
        expect(db).toBe(fakeDb);
        if (source === "ArtistFail") {
          throw new Error("source failed");
        }
        return resultFor(source, 2);
      },
      { operationMode: "filter", optionsHash: "delete-filter-filter-all" },
    );

    const partialResult = await executeDeleteWithFileInput(
      undefined,
      tempDir,
      createOptions({
        keepTracking: false,
        trackingDatabase: dbPath,
        cliSourceEntries: [{ path: "ArtistOk" }, { path: "ArtistFail" }],
      }),
      tail,
    );

    expect(partialResult.deleted).toBe(2);
    expect(partialResult.failed).toEqual([{ path: "ArtistFail", message: "source failed" }]);
    expect(mocks.initializeDatabase).toHaveBeenCalledWith(dbPath);
    expect(mocks.createOperation).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({
        command: "delete",
        mode: "filter",
        inputFile: "cli",
        optionsHash: "delete-filter-filter-all",
        totalSources: 2,
      }),
    );
    expect(mocks.createHistorySession).toHaveBeenCalledWith("delete", fakeDb);
    expect(closeRecorder).toHaveBeenCalledTimes(1);
    expect(mocks.updateOperationCounts).toHaveBeenCalledWith(fakeDb, 42, {
      totalSources: 2,
      completedCount: 1,
      failedCount: 1,
    });
    expect(mocks.updateOperationStatus).toHaveBeenCalledWith(fakeDb, 42, "partial");
    expect(mocks.closeDatabase).toHaveBeenCalledWith(fakeDb);
  });

  it("reads sources from a temp input file and continues after a per-source failure", async () => {
    const inputFile = path.join(tempDir, "sources.txt");
    await writeFile(inputFile, "ArtistA\n# comment\nArtistB\n");

    const tail = tailFor(async (source) => {
      if (source === "ArtistA") {
        throw new Error("boom");
      }
      return resultFor(source, 3);
    });

    const result = await executeDeleteWithFileInput(
      undefined,
      tempDir,
      createOptions({ file: inputFile }),
      tail,
    );

    expect(result.deleted).toBe(3);
    expect(result.failed).toEqual([{ path: "ArtistA", message: "boom" }]);
  });

  it("requires a source or a non-empty temp input file", async () => {
    const tail = tailFor(async (source) => resultFor(source, 0));
    await expect(
      executeDeleteWithFileInput(undefined, tempDir, createOptions(), tail),
    ).rejects.toThrow("Either source argument or --file option is required");

    const emptyFile = path.join(tempDir, "empty.txt");
    await writeFile(emptyFile, "# only a comment\n");
    await expect(
      executeDeleteWithFileInput(undefined, tempDir, createOptions({ file: emptyFile }), tail),
    ).rejects.toThrow(`No source paths found in file: ${emptyFile}`);
  });

  it("does not trigger a scan when nothing was deleted", async () => {
    const tail = tailFor(async (source) => resultFor(source, 0));
    const result = await executeDeleteWithFileInput("ArtistA", tempDir, createOptions(), tail);
    expect(result.deleted).toBe(0);
    expect(mocks.scanTrigger).not.toHaveBeenCalled();
  });
});
