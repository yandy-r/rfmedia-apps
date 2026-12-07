/**
 * Regression coverage for YAN-3205 / GitHub #19: repeated `rfmedia sync` runs
 * reuse the prior SQLite inventory. Real filesystem and real SQLite against
 * synthetic temporary fixtures; only process-wide config and output are mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SyncOptions } from "../types/inventory.js";

vi.mock("../lib/loaded-config.js", () => ({ getLoadedConfig: vi.fn(() => undefined) }));
vi.mock("../lib/adapters/action-helpers.js", () => ({
  resolveOptionalScanAdapter: vi.fn(() => ({ adapter: undefined })),
}));
vi.mock("../lib/table-format.js", () => ({ formatSyncSummaryTable: vi.fn(() => "summary") }));
vi.mock("../lib/logger.js", () => ({
  formatDryRun: vi.fn((message: string) => `[DRY-RUN] ${message}`),
  isJsonMode: vi.fn(() => true),
  logDebug: vi.fn(),
  logError: vi.fn(),
  logInfo: vi.fn(),
  logSuccess: vi.fn(),
  logWarn: vi.fn(),
}));

import { executeSyncWithFileInput } from "./sync.js";
import { buildSyncInventoryKey } from "../lib/inventory.js";

let root: string;
let sourceDir: string;
let dbPath: string;

function syncOptions(
  destination: string,
  overrides: {
    dryRun?: boolean;
    resetInventory?: boolean;
    end?: number;
    force?: boolean;
  } = {},
): { destination: string; options: SyncOptions } {
  const dryRun = overrides.dryRun ?? false;
  return {
    destination,
    options: {
      copyOptions: {
        mode: { type: "album", range: { start: 1, end: overrides.end ?? 1, padWidth: 3 } },
        albumOnly: false,
        hardlink: false,
        force: overrides.force ?? false,
        dryRun,
        workers: 1,
        cliSourceEntries: [{ path: sourceDir }],
        trackingDatabase: dbPath,
      },
      dryRun,
      force: overrides.force ?? false,
      resetInventory: overrides.resetInventory ?? false,
      deleteDowngraded: true,
    },
  };
}

async function run(
  destination: string,
  overrides: Parameters<typeof syncOptions>[1] = {},
): Promise<Awaited<ReturnType<typeof executeSyncWithFileInput>>> {
  const { options } = syncOptions(destination, overrides);
  return executeSyncWithFileInput(destination, options);
}

function countRows(table: "operations" | "inventory"): number {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  } finally {
    db.close();
  }
}

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  root = await mkdtemp(path.join(tmpdir(), "rfmedia-sync-reuse-"));
  sourceDir = path.join(root, "source", "Artist");
  await mkdir(path.join(sourceDir, "Album"), { recursive: true });
  await writeFile(path.join(sourceDir, "Album", "track.flac"), "synthetic audio bytes");
  await mkdir(path.join(root, "dest"));
  await mkdir(path.join(root, "other-dest"));
  dbPath = path.join(root, "tracking.db");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe("sync inventory reuse", () => {
  it("classifies an unchanged second run as unchanged using the prior operation", async () => {
    const destination = path.join(root, "dest");

    const first = await run(destination);
    expect(first.newFilesCopied).toBe(1);
    expect(first.unchangedFilesSkipped).toBe(0);

    const second = await run(destination);
    expect(second.newFilesCopied).toBe(0);
    expect(second.unchangedFilesSkipped).toBe(1);
    expect(second.failed).toEqual([]);

    // The second run reused the operation instead of starting an empty one.
    expect(countRows("operations")).toBe(1);
    expect(countRows("inventory")).toBe(1);
  });

  it("persists absolute destination paths when given a relative destination", async () => {
    const destination = path.join(root, "dest");
    const relative = path.relative(process.cwd(), destination);
    expect(path.isAbsolute(relative)).toBe(false);

    await run(relative);
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const rows = db.prepare("SELECT dest_path FROM inventory").all() as Array<{
        dest_path: string;
      }>;
      expect(rows).toHaveLength(1);
      expect(rows[0]?.dest_path.startsWith(destination + path.sep)).toBe(true);
    } finally {
      db.close();
    }

    // The absolute spelling of the same directory reuses that inventory.
    const again = await run(destination);
    expect(again.unchangedFilesSkipped).toBe(1);
    expect(countRows("operations")).toBe(1);
  });

  it("keeps inventory isolated per destination", async () => {
    await run(path.join(root, "dest"));

    const other = await run(path.join(root, "other-dest"));
    expect(other.newFilesCopied).toBe(1);
    expect(other.unchangedFilesSkipped).toBe(0);
    expect(countRows("operations")).toBe(2);
  });

  it("keeps inventory isolated per option set", async () => {
    const destination = path.join(root, "dest");
    await run(destination);

    // A different range is a different option set: it gets its own operation.
    const widened = await run(destination, { end: 2 });
    expect(widened.unchangedFilesSkipped).toBe(0);
    expect(countRows("operations")).toBe(2);

    // The original option set still finds its own inventory.
    const again = await run(destination);
    expect(again.unchangedFilesSkipped).toBe(1);
    expect(again.newFilesCopied).toBe(0);
  });

  it("scopes the inventory key to the filter output layout and criteria", () => {
    const destination = path.join(root, "dest");
    const filterKey = (rating: Record<string, unknown>): string =>
      buildSyncInventoryKey(
        {
          ...syncOptions(destination).options.copyOptions,
          mode: {
            type: "filter",
            rating: { minRating: 80, outputFolder: "liked", preserveStructure: false, ...rating },
          },
        },
        destination,
      );

    const base = filterKey({});
    expect(filterKey({})).toBe(base);
    expect(base.startsWith("filter-r80@scope-")).toBe(true);
    expect(filterKey({ outputFolder: "favorites" })).not.toBe(base);
    expect(filterKey({ preserveStructure: true })).not.toBe(base);
    expect(filterKey({ albumMode: true })).not.toBe(base);
    expect(filterKey({ minDuration: 120 })).not.toBe(base);
    // Key order in the options object never changes the key.
    expect(filterKey({ preserveStructure: false, outputFolder: "liked", minRating: 80 })).toBe(
      base,
    );
  });

  it("re-copies unchanged files under --force while reusing the operation", async () => {
    const destination = path.join(root, "dest");
    await run(destination);

    const forced = await run(destination, { force: true });
    expect(forced.unchangedFilesSkipped).toBe(0);
    expect(forced.newFilesCopied).toBe(1);
    expect(forced.failed).toEqual([]);
    expect(countRows("operations")).toBe(1);
  });

  it("starts from fresh inventory when reset is requested", async () => {
    const destination = path.join(root, "dest");
    await run(destination);

    const reset = await run(destination, { resetInventory: true });
    expect(reset.unchangedFilesSkipped).toBe(0);
    expect(countRows("operations")).toBe(2);
  });

  it("previews with prior inventory and leaves the database unchanged in dry-run", async () => {
    const destination = path.join(root, "dest");
    await run(destination);
    const before = await readFile(dbPath);
    const operationsBefore = countRows("operations");
    const inventoryBefore = countRows("inventory");

    const preview = await run(destination, { dryRun: true });
    expect(preview.unchangedFilesSkipped).toBe(1);
    expect(preview.newFilesCopied).toBe(0);

    expect(Buffer.compare(await readFile(dbPath), before)).toBe(0);
    expect(countRows("operations")).toBe(operationsBefore);
    expect(countRows("inventory")).toBe(inventoryBefore);
  });

  it("does not create a database in dry-run when none exists", async () => {
    const preview = await run(path.join(root, "dest"), { dryRun: true });
    expect(preview.newFilesCopied).toBe(1);
    await expect(readFile(dbPath)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
