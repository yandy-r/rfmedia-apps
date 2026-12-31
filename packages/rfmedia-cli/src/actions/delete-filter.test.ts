import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const mockResolveOptionalScanAdapter = vi.hoisted(() => vi.fn());
const mockScanTrigger = vi.hoisted(() => vi.fn());
const mockConfirm = vi.hoisted(() => vi.fn());

vi.mock("../lib/adapters/action-helpers.js", () => ({
  resolveOptionalScanAdapter: mockResolveOptionalScanAdapter,
}));

vi.mock("../lib/prompt.js", () => ({
  confirm: mockConfirm,
}));

vi.mock("../lib/loaded-config.js", () => ({
  getLoadedConfig: vi.fn(() => ({})),
}));

vi.mock("../lib/logger.js", () => ({
  logInfo: vi.fn(),
  logDebug: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
  logSuccess: vi.fn(),
  formatDryRun: vi.fn((message: string) => `[DRY-RUN] ${message}`),
  isJsonMode: vi.fn(() => false),
}));

vi.mock("@rfmedia/common/progress", () => ({
  withSpinner: vi.fn(async (_message: string, fn: () => Promise<unknown>) => fn()),
}));

vi.mock("../lib/history.js", () => ({
  createHistorySession: vi.fn(),
  isHistoryEnabled: vi.fn(() => false),
}));

import type { DeleteOptions } from "../types/index.js";
import { pathExists } from "../lib/filesystem.js";
import { executeFilterDeleteWithFileInput } from "./delete-filter.js";

describe("executeFilterDeleteWithFileInput adapter scan integration", () => {
  let tempDir: string;
  let sourceDir: string;
  let destinationDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();

    tempDir = await mkdtemp(path.join(tmpdir(), "rfmedia-delete-filter-test-"));
    sourceDir = path.join(tempDir, "source", "Artist");
    destinationDir = path.join(tempDir, "destination");

    await mkdir(sourceDir, { recursive: true });
    await mkdir(path.join(sourceDir, "Album"), { recursive: true });

    const likedSongsDir = path.join(destinationDir, "Artist", "liked-songs");
    await mkdir(likedSongsDir, { recursive: true });
    await writeFile(path.join(likedSongsDir, "track.mp3"), "dummy");

    mockScanTrigger.mockResolvedValue({
      success: true,
      message: "scan queued",
    });

    mockResolveOptionalScanAdapter.mockReturnValue({
      adapter: {
        capabilities: { scan: true },
        scan: { trigger: mockScanTrigger },
      },
      scanPerSource: false,
      libraryName: "Music",
    });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  function createOptions(overrides: Partial<DeleteOptions> = {}): DeleteOptions {
    return {
      mode: {
        type: "filter",
        rating: {
          outputFolder: "liked-songs",
          preserveStructure: false,
        },
      },
      albumOnly: false,
      force: true,
      dryRun: false,
      workers: 1,
      useTrash: false,
      keepTracking: true,
      ...overrides,
    };
  }

  it.each([
    { albumMode: false, remaining: ["Other-999", "liked-songs", "liked-songs-009"] },
    { albumMode: true, remaining: ["liked-songs", "liked-songs-009"] },
  ])(
    "applies count per matching folder in albumMode=$albumMode",
    async ({ albumMode, remaining }) => {
      const artist = path.join(destinationDir, "Artist");
      for (const name of ["liked-songs-009", "liked-songs-0010", "Other-999"]) {
        await mkdir(path.join(artist, name));
      }

      await executeFilterDeleteWithFileInput(
        sourceDir,
        destinationDir,
        createOptions({
          count: 1,
          mode: {
            type: "filter",
            rating: { outputFolder: "liked-songs", preserveStructure: false, albumMode },
          },
        }),
      );

      expect((await readdir(artist)).sort()).toEqual(remaining);
    },
  );

  it("triggers adapter scan when deletions were made", async () => {
    const result = await executeFilterDeleteWithFileInput(
      sourceDir,
      destinationDir,
      createOptions(),
    );

    expect(result.deleted).toBe(1);
    expect(mockResolveOptionalScanAdapter).toHaveBeenCalledTimes(1);
    expect(mockScanTrigger).toHaveBeenCalledTimes(1);
  });

  it("does not trigger scan when optional adapter is unavailable", async () => {
    mockResolveOptionalScanAdapter.mockReturnValue({
      adapter: undefined,
      scanPerSource: false,
      libraryName: "Music",
    });

    const result = await executeFilterDeleteWithFileInput(
      sourceDir,
      destinationDir,
      createOptions(),
    );

    expect(result.deleted).toBe(1);
    expect(mockScanTrigger).not.toHaveBeenCalled();
  });

  it("leaves temp files intact when confirmation is declined and deletes when accepted", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const likedSongsDir = path.join(destinationDir, "Artist", "liked-songs");
      mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

      const declined = await executeFilterDeleteWithFileInput(
        sourceDir,
        destinationDir,
        createOptions({ force: false }),
      );
      expect(mockConfirm).toHaveBeenCalledWith("Proceed with deletion?");
      expect(declined.deleted).toBe(0);
      expect(await pathExists(likedSongsDir)).toBe(true);
      expect(mockScanTrigger).not.toHaveBeenCalled();

      const accepted = await executeFilterDeleteWithFileInput(
        sourceDir,
        destinationDir,
        createOptions({ force: false }),
      );
      expect(accepted.deleted).toBe(1);
      expect(await pathExists(likedSongsDir)).toBe(false);
      expect(mockScanTrigger).toHaveBeenCalledTimes(1);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("skips confirmation, keeps temp files, and skips real scan in dry-run mode", async () => {
    const likedSongsDir = path.join(destinationDir, "Artist", "liked-songs");

    const result = await executeFilterDeleteWithFileInput(
      sourceDir,
      destinationDir,
      createOptions({ force: false, dryRun: true }),
    );

    expect(mockConfirm).not.toHaveBeenCalled();
    expect(result.deleted).toBe(1);
    expect(await pathExists(likedSongsDir)).toBe(true);
    expect(mockScanTrigger).not.toHaveBeenCalled();
  });
});
