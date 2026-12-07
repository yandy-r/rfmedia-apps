/**
 * Filter-mode diff restores a missing destination for an unchanged source, so
 * reusing inventory across sync runs never hides a deleted copy (YAN-3205).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { join } from "node:path";

vi.mock("./ratings.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ratings.js")>();
  return { ...actual, readRating: vi.fn(async () => ({ value: 0.9 })) };
});

import { cleanupTempDir, createTempTestDir, createTestFile } from "../test-utils/filesystem.js";
import { computeFilterSyncDiff, getFileMetadata } from "./inventory.js";
import type { FileInventoryEntry, SourceInventory } from "../types/inventory.js";
import type { RatingFilter } from "../types/options.js";

const filter: RatingFilter = {
  minRating: 80,
  outputFolder: "liked-songs",
  preserveStructure: false,
};

let root: string;

beforeEach(async () => {
  root = await createTempTestDir("rfmedia-filter-dest-");
});

afterEach(async () => {
  await cleanupTempDir(root);
});

async function inventoryFor(sourceDir: string, filePath: string, destPath: string) {
  const meta = await getFileMetadata(filePath);
  const entry: FileInventoryEntry = {
    relativePath: "Album/track.flac",
    mtime: meta.mtime,
    size: meta.size,
    rating: 0.9,
    destPath,
    copiedAt: Date.now(),
  };
  const inventory: SourceInventory = {
    source: sourceDir,
    lastScan: Date.now(),
    files: new Map([[entry.relativePath, entry]]),
  };
  return inventory;
}

describe("computeFilterSyncDiff destination check for unchanged sources", () => {
  it("re-copies an unchanged qualifying track whose destination is missing", async () => {
    const sourceDir = join(root, "source");
    const filePath = join(sourceDir, "Album", "track.flac");
    await createTestFile(filePath);
    const destPath = join(root, "dest", "liked-songs", "track.flac");

    const diff = await computeFilterSyncDiff(
      sourceDir,
      await inventoryFor(sourceDir, filePath, destPath),
      filter,
      join(root, "dest"),
    );

    expect(diff.updatedFiles).toEqual([filePath]);
    expect(diff.unchangedFiles).toEqual([]);
  });

  it("keeps an unchanged qualifying track unchanged while its destination exists", async () => {
    const sourceDir = join(root, "source");
    const filePath = join(sourceDir, "Album", "track.flac");
    await createTestFile(filePath);
    const destPath = join(root, "dest", "liked-songs", "track.flac");
    await createTestFile(destPath);

    const diff = await computeFilterSyncDiff(
      sourceDir,
      await inventoryFor(sourceDir, filePath, destPath),
      filter,
      join(root, "dest"),
    );

    expect(diff.unchangedFiles).toEqual([filePath]);
    expect(diff.updatedFiles).toEqual([]);
  });
});
