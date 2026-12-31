/**
 * Layout tests for plex-copy.ts: album folders and filter (single output folder).
 *
 * Unlike plex-copy.test.ts, these run the real filesystem, range and parallel
 * helpers against a temporary directory. The database, Plex, ffmpeg and rating
 * writes stay mocked, so nothing outside the temporary directory is touched.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const mockLogger = vi.hoisted(() => ({
  logInfo: vi.fn(),
  logWarn: vi.fn(),
  logDebug: vi.fn<(message: string) => void>(),
  logError: vi.fn(),
  logSuccess: vi.fn(),
  formatDryRun: vi.fn((message: string) => message),
  isJsonMode: vi.fn(() => true),
}));
const mockPlexQuery = vi.hoisted(() => ({ executePlexQuery: vi.fn() }));
const mockSyncHelper = vi.hoisted(() => ({ syncTrackRating: vi.fn() }));
const mockConvert = vi.hoisted(() => ({
  convertFile: vi.fn(),
  getConvertedFilename: vi.fn((name: string, format: string) =>
    name.replace(/\.[^.]+$/, `.${format}`),
  ),
}));
const mockProgressBar = vi.hoisted(() => ({
  created: vi.fn<(options: { totalFiles: number; totalBytes: number }) => void>(),
  updateFile: vi.fn<(size: number) => void>(),
}));

const copySpy = vi.hoisted(() => ({
  /** Destinations in the order the copies ran. */
  destinations: [] as string[],
  /** Destination that fails instead of being copied. */
  failAt: undefined as string | undefined,
}));

vi.mock("../lib/logger.js", () => mockLogger);
vi.mock("../lib/filesystem.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/filesystem.js")>();
  return {
    ...original,
    copyOrLink: async (source: string, dest: string, hardlink: boolean) => {
      copySpy.destinations.push(dest);
      if (dest === copySpy.failAt) {
        throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
      }
      return await original.copyOrLink(source, dest, hardlink);
    },
  };
});
vi.mock("./plex-query.js", () => mockPlexQuery);
vi.mock("../lib/sync-helper.js", () => mockSyncHelper);
vi.mock("../lib/convert.js", () => mockConvert);
vi.mock("../lib/progress-bar.js", () => ({
  CopyProgressBar: class {
    updateFile = mockProgressBar.updateFile;
    start = vi.fn();
    stop = vi.fn();
    constructor(options: { totalFiles: number; totalBytes: number }) {
      mockProgressBar.created(options);
    }
  },
}));
vi.mock("../lib/db.js", () => ({
  initializeDatabase: vi.fn(async () => ({})),
  closeDatabase: vi.fn(),
  getPlexQuery: vi.fn(),
  getPlexQueryResults: vi.fn(),
}));
vi.mock("../lib/config.js", () => ({
  resolveUndoDatabasePath: vi.fn(() => "unused.db"),
  getAllowedLibraryRoots: vi.fn(() => []),
}));
vi.mock("../lib/loaded-config.js", () => ({ getLoadedConfig: vi.fn(async () => ({})) }));
vi.mock("../lib/adapters/action-helpers.js", () => ({
  extractTrackFilePaths: vi.fn(async (rows: { file_path: string }[]) => ({
    valid: rows.map((row) => row.file_path),
    missing: [],
  })),
  resolveOptionalScanAdapter: vi.fn(() => {
    throw new Error("Plex scan must not run in layout tests");
  }),
}));

import { executePlexCopy, type PlexCopyQueryActionOptions } from "./plex-copy.js";

const RANGE = { start: 1, end: 2, padWidth: 3 };

let root: string;
let library: string;
let destination: string;

/** Writes source files (content = relative path) and returns them as the query result. */
async function seedTracks(...relativePaths: string[]): Promise<void> {
  const tracks = [];
  for (const relativePath of relativePaths) {
    const filePath = path.join(library, relativePath);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, relativePath);
    tracks.push({ filePath, userRating: 8 });
  }
  mockPlexQuery.executePlexQuery.mockResolvedValue({ tracks });
}

async function runCopy(options: Partial<PlexCopyQueryActionOptions>) {
  return await executePlexCopy({
    mode: "query",
    library: "Music",
    type: "track",
    destination,
    workers: 1,
    progress: false,
    plexScan: false,
    ...options,
  });
}

/** Maps every regular file under the destination to its content. */
async function readTree(): Promise<Record<string, string>> {
  const entries = await readdir(destination, { recursive: true, withFileTypes: true });
  const tree: Record<string, string> = {};
  for (const entry of entries.filter((item) => item.isFile())) {
    const filePath = path.join(entry.parentPath, entry.name);
    tree[path.relative(destination, filePath)] = await readFile(filePath, "utf8");
  }
  return tree;
}

async function writeDestination(relativePath: string, content: string): Promise<void> {
  const filePath = path.join(destination, relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
}

/** Destinations logged by a dry run, in order. */
function dryRunDestinations(): string[] {
  return mockLogger.logDebug.mock.calls
    .map(([message]) => message)
    .filter((message) => message.startsWith("[DRY RUN] copy: "))
    .map((message) => path.relative(destination, message.slice(message.indexOf(" -> ") + 4)));
}

beforeEach(async () => {
  vi.clearAllMocks();
  copySpy.destinations.length = 0;
  copySpy.failAt = undefined;
  mockSyncHelper.syncTrackRating.mockResolvedValue({ success: true });
  mockConvert.convertFile.mockImplementation(async (source: string, dest: string) => {
    await writeFile(dest, `converted:${await readFile(source, "utf8")}`);
  });
  root = await mkdtemp(path.join(tmpdir(), "rfmedia-plex-copy-layouts-"));
  library = path.join(root, "library");
  destination = path.join(root, "dest");
  await mkdir(destination);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("executePlexCopy layouts - destinations", () => {
  const cases: {
    name: string;
    options: Partial<PlexCopyQueryActionOptions>;
    expected: Record<string, string>;
  }[] = [
    {
      name: "album mode keeps album folders",
      options: { albumMode: true },
      expected: {
        "Art/One/song.flac": "Art/One/song.flac",
        "Art/Two/song.flac": "Art/Two/song.flac",
      },
    },
    {
      name: "album mode with a range numbers the album folders",
      options: { albumMode: true, range: RANGE },
      expected: {
        "Art/One-001/song.flac": "Art/One/song.flac",
        "Art/One-002/song.flac": "Art/One/song.flac",
        "Art/Two-001/song.flac": "Art/Two/song.flac",
        "Art/Two-002/song.flac": "Art/Two/song.flac",
      },
    },
    {
      name: "filter mode numbers duplicate names across albums",
      options: { outputFolder: "liked" },
      expected: {
        "Art/liked/song.flac": "Art/One/song.flac",
        "Art/liked/song-002.flac": "Art/Two/song.flac",
      },
    },
    {
      name: "filter mode with preserveStructure and a range numbers the files",
      options: { outputFolder: "liked", preserveStructure: true, range: RANGE },
      expected: {
        "Art/liked/One/song-001.flac": "Art/One/song.flac",
        "Art/liked/One/song-002.flac": "Art/One/song.flac",
        "Art/liked/Two/song-001.flac": "Art/Two/song.flac",
        "Art/liked/Two/song-002.flac": "Art/Two/song.flac",
      },
    },
  ];

  it.each(cases)("$name", async ({ options, expected }) => {
    await seedTracks("Art/One/song.flac", "Art/Two/song.flac");

    const result = await runCopy(options);

    const contents = Object.values(expected);
    expect(await readTree()).toEqual(expected);
    expect(result).toEqual({
      created: contents.length,
      skipped: 0,
      failed: [],
      totalSize: contents.join("").length,
    });
  });
});

describe.each([
  {
    layout: "album mode",
    options: { albumMode: true, range: RANGE },
    dest: (track: string, copy: number) => `Art/Alb-00${copy}/${track}.flac`,
    // One numbered folder is finished before the next one starts.
    order: ["a1", "b1", "a2", "b2"],
    reachedAfterA2Fails: ["a1", "b1"],
  },
  {
    layout: "filter mode",
    options: { outputFolder: "liked", range: RANGE },
    dest: (track: string, copy: number) => `Art/liked/${track}-00${copy}.flac`,
    // Every copy of one track is finished before the next track starts.
    order: ["a1", "a2", "b1", "b2"],
    reachedAfterA2Fails: ["a1"],
  },
])("executePlexCopy layouts - copy loop in $layout", (testCase) => {
  const { options, dest, order, reachedAfterA2Fails } = testCase;
  const destOf = (id: string) => dest(id.charAt(0), Number(id.charAt(1)));

  beforeEach(async () => {
    await seedTracks("Art/Alb/a.flac", "Art/Alb/b.flac");
  });

  it("copies in layout order", async () => {
    await runCopy(options);

    expect(copySpy.destinations.map((file) => path.relative(destination, file))).toEqual(
      order.map(destOf),
    );
  });

  it("logs the same order in a dry run and writes nothing", async () => {
    const result = await runCopy({ ...options, dryRun: true });

    expect(dryRunDestinations()).toEqual(order.map(destOf));
    expect(await readTree()).toEqual({});
    expect(result.created).toBe(4);
  });

  it("creates every copy with parallel workers", async () => {
    const result = await runCopy({ ...options, workers: 4 });

    expect(Object.keys(await readTree()).sort()).toEqual(order.map(destOf).sort());
    expect(result.created).toBe(4);
  });

  it("hardlinks every copy to its source", async () => {
    await runCopy({ ...options, hardlink: true });

    const { ino } = await stat(path.join(library, "Art/Alb/a.flac"));
    expect((await stat(path.join(destination, dest("a", 1)))).ino).toBe(ino);
    expect((await stat(path.join(destination, dest("a", 2)))).ino).toBe(ino);
  });

  it("keeps an existing first copy and makes later copies from it", async () => {
    await writeDestination(dest("a", 1), "already there");

    const result = await runCopy(options);

    const tree = await readTree();
    expect(tree[dest("a", 1)]).toBe("already there");
    expect(tree[dest("a", 2)]).toBe("already there");
    expect(tree[dest("b", 2)]).toBe("Art/Alb/b.flac");
    expect(result).toMatchObject({ created: 3, skipped: 1, failed: [] });
  });

  it("converts once per track and copies the converted file", async () => {
    await runCopy({ ...options, convertFormat: "mp3" });

    const tree = await readTree();
    const mp3 = (copy: number) => dest("a", copy).replace(".flac", ".mp3");
    expect(mockConvert.convertFile).toHaveBeenCalledTimes(2);
    expect(tree[mp3(1)]).toBe("converted:Art/Alb/a.flac");
    expect(tree[mp3(2)]).toBe("converted:Art/Alb/a.flac");
  });

  it("syncs ratings on the first copy only", async () => {
    await runCopy({ ...options, syncRatings: true });

    expect(mockSyncHelper.syncTrackRating.mock.calls.map(([file]) => file)).toEqual([
      path.join(destination, dest("a", 1)),
      path.join(destination, dest("b", 1)),
    ]);
  });

  it("advances progress for created and skipped files", async () => {
    await writeDestination(dest("a", 1), "already there");

    await runCopy({ ...options, progress: true });

    const size = "Art/Alb/a.flac".length;
    expect(mockProgressBar.created).toHaveBeenCalledWith(
      expect.objectContaining({ totalFiles: 4, totalBytes: size * 4 }),
    );
    expect(mockProgressBar.updateFile.mock.calls).toEqual([[size], [size], [size], [size]]);
  });

  it("records a failed copy and carries on from the original source", async () => {
    copySpy.failAt = path.join(destination, dest("a", 1));

    const result = await runCopy(options);

    expect(Object.keys(await readTree()).sort()).toEqual(["b1", "a2", "b2"].map(destOf).sort());
    expect(result.created).toBe(3);
    expect(result.failed).toEqual([
      { path: path.join(library, "Art/Alb/a.flac"), message: "disk full", code: "ENOSPC" },
    ]);
    expect(mockLogger.logDebug).toHaveBeenCalledWith(
      expect.stringContaining("Art/Alb/a.flac (suffix 001): disk full"),
    );
  });

  it("makes no later copies of a track whose first copy failed with failFast", async () => {
    copySpy.failAt = path.join(destination, dest("a", 1));

    const result = await runCopy({ ...options, failFast: true });

    expect(await readTree()).toEqual({});
    expect(result).toMatchObject({ created: 0, skipped: 0 });
    expect(result.failed).toHaveLength(1);
  });

  it("stops after the first failure with failFast", async () => {
    copySpy.failAt = path.join(destination, dest("a", 2));

    const result = await runCopy({ ...options, failFast: true });

    expect(Object.keys(await readTree()).sort()).toEqual(reachedAfterA2Fails.map(destOf).sort());
    expect(result.failed).toHaveLength(1);
  });
});
