/**
 * Album mode delete logic for rfmedia CLI.
 *
 * Implements reverse-order deletion of numbered album copies.
 * When --count=5, deletes the 5 highest suffixes (e.g., 010, 009, 008, 007, 006).
 * When --range=008-010, deletes the specified suffixes.
 *
 * Supports:
 * - Database tracking removal (unless --keep-tracking)
 * - Trash mode (move to trash instead of permanent delete)
 * - History recording for undo support
 * - Dry-run preview
 */

import path from "node:path";

import { pathExists } from "../lib/filesystem.js";
import type { HistoryRecorder } from "../lib/history.js";
import { isJsonMode, logDebug, logInfo, logWarn } from "../lib/logger.js";
import { listNumberedSuffixDirs } from "../lib/range.js";
import { withSpinner } from "@rfmedia/common/progress";
import { confirm } from "../lib/prompt.js";
import { deleteCompletedAlbumCopyByPath } from "../lib/db.js";
import {
  deleteDirectory,
  executeDeleteWithFileInput,
  filterSuffixesToDelete,
} from "./delete-execution.js";
import type { DbConnection } from "../types/db.js";
import type { DeleteOptions, DeleteResult, PathEntry } from "../types/index.js";

/**
 * Builds per-source options by applying YAML per-source overrides.
 *
 * Per-source values (from YAML --paths) take precedence over CLI options.
 * For album mode, handles: count, range, convertFormat
 *
 * @param baseOptions - Base options from CLI/config
 * @param entry - Source entry with optional per-source overrides
 * @returns Modified options with per-source values applied
 */
function buildPerSourceOptions(baseOptions: DeleteOptions, entry: PathEntry): DeleteOptions {
  if (entry.count === undefined && !entry.range && !entry.convertFormat) {
    return baseOptions;
  }

  let options = { ...baseOptions };

  // Apply per-source count (only if CLI count not specified)
  if (entry.count !== undefined && baseOptions.count === undefined) {
    options = { ...options, count: entry.count };
    logDebug(`Per-source count: ${entry.count}`);
  }

  // Apply per-source range (only if no count specified and CLI range not specified)
  if (
    entry.range &&
    baseOptions.cliRange === undefined &&
    entry.count === undefined &&
    baseOptions.count === undefined
  ) {
    options = { ...options, cliRange: entry.range };
    logDebug(`Per-source range: ${entry.range.start}-${entry.range.end}`);
  }

  // Apply per-source convertFormat (for filename matching)
  if (entry.convertFormat) {
    options = { ...options, convertFormat: entry.convertFormat };
    logDebug(`Per-source convert: ${entry.convertFormat}`);
  }

  return options;
}

/**
 * Suffix information for a discovered album copy.
 */
interface AlbumSuffix {
  /** Suffix number (e.g., 5 for Album-005) */
  suffixNum: number;
  /** Formatted suffix string (e.g., "005") */
  suffix: string;
  /** Full path to the album directory */
  path: string;
  /** Base album name without suffix */
  albumName: string;
}

/**
 * Discovers all numbered album copies in an artist directory.
 *
 * Scans for directories matching the pattern `AlbumName-XXX` where XXX is 3+ digits.
 * Returns results sorted by suffix in descending order (highest first).
 *
 * @param artistDir - Path to the artist directory
 * @returns Array of album suffixes, sorted descending by suffix number
 */
async function discoverAlbumSuffixes(artistDir: string): Promise<AlbumSuffix[]> {
  const scanOperation = async (): Promise<AlbumSuffix[]> => {
    return (await listNumberedSuffixDirs(artistDir))
      .map(({ suffixNum, suffix, path, baseName }) => ({
        suffixNum,
        suffix,
        path,
        albumName: baseName,
      }))
      .sort((a, b) => b.suffixNum - a.suffixNum);
  };

  if (isJsonMode()) {
    return scanOperation();
  }

  return withSpinner(`Scanning album copies in ${path.basename(artistDir)}`, scanOperation);
}

/**
 * Executes album mode delete operation for a single source.
 *
 * In artist mode (default): treats source as an artist folder, deleting
 * numbered album copies from the destination artist folder.
 *
 * In album-only mode (--album-only): treats source as a single album,
 * extracting artist name from parent directory.
 *
 * Processes suffixes in reverse order (highest first) when using --count.
 *
 * @param source - Source path (artist folder or album folder)
 * @param destination - Destination directory containing artist folders
 * @param options - Delete options with mode, range/count, albumOnly, etc.
 * @param recorder - Optional history recorder for undo support
 * @param db - Optional database connection for tracking removal
 * @returns Result with deleted/skipped/failed counts
 */
export async function executeAlbumDelete(
  source: string,
  destination: string,
  options: DeleteOptions,
  recorder?: HistoryRecorder,
  db?: DbConnection,
): Promise<DeleteResult> {
  const { albumOnly, dryRun, useTrash, keepTracking } = options;

  const result: DeleteResult = {
    source,
    deleted: 0,
    skipped: 0,
    trackingRemoved: 0,
    failed: [],
  };

  let artistName: string;
  if (albumOnly) {
    // Album-only mode: source is an album, extract artist from parent
    artistName = path.basename(path.dirname(source));
  } else {
    // Artist mode: source is an artist folder
    artistName = path.basename(source);
  }

  const artistDest = path.join(destination, artistName);

  if (!(await pathExists(artistDest))) {
    logWarn(`Artist destination does not exist: ${artistDest}`);
    return result;
  }

  // Discover all album suffixes in the destination
  const allSuffixes = await discoverAlbumSuffixes(artistDest);

  if (allSuffixes.length === 0) {
    return result;
  }

  const suffixesToDelete = filterSuffixesToDelete(allSuffixes, source, options);

  if (suffixesToDelete.length === 0) {
    return result;
  }

  for (const suffix of suffixesToDelete) {
    logDebug(`  - ${suffix.albumName}-${suffix.suffix}`);
  }

  if (dryRun) {
    logWarn("[DRY-RUN] Previewing deletions...");
  }

  for (const suffix of suffixesToDelete) {
    const deleteResult = await deleteDirectory(suffix.path, useTrash, recorder, dryRun);

    if (deleteResult.success) {
      result.deleted++;

      // Remove tracking entries (unless --keep-tracking)
      // This removes from ALL operations, not just one, to ensure re-copy works
      if (!keepTracking && db && !dryRun) {
        // Album name is just the album folder name (source identifies artist)
        const trackingDeleted = deleteCompletedAlbumCopyByPath(
          db,
          source,
          suffix.albumName,
          suffix.suffix,
        );
        result.trackingRemoved += trackingDeleted;
      }
    } else {
      result.failed.push({
        path: suffix.path,
        message: deleteResult.error?.message ?? "Unknown error",
        code: (deleteResult.error as NodeJS.ErrnoException)?.code,
      });
    }
  }

  // Per-source summary suppressed - rely on multi-source summary table
  return result;
}

/**
 * Executes album delete with support for file-based input.
 *
 * If `options.file` is provided, reads source paths from the file and processes
 * each one. Otherwise, uses the provided source argument directly.
 *
 * When processing multiple sources from a file, errors on individual sources
 * are logged but do not stop processing of remaining sources. The final result
 * aggregates all operations.
 *
 * @param source - Source path (used when options.file is not provided)
 * @param destination - Destination directory where artist folders exist
 * @param options - Delete options including optional file path
 * @returns Aggregated result across all sources
 */
export async function executeAlbumDeleteWithFileInput(
  source: string | undefined,
  destination: string,
  options: DeleteOptions,
): Promise<DeleteResult> {
  return executeDeleteWithFileInput(source, destination, options, {
    operationMode: "album",
    optionsHash: `delete-album-${options.cliRange ? `${options.cliRange.start}-${options.cliRange.end}` : options.count ? `count-${options.count}` : "all"}`,
    buildPerSourceOptions: (entry) => buildPerSourceOptions(options, entry),
    executeSource: (entrySource, entryDestination, entryOptions, recorder, db) =>
      executeAlbumDelete(entrySource, entryDestination, entryOptions, recorder, db),
    preview: async (sourceEntries) => {
      logInfo("");
      logInfo("The following album copies will be deleted:");
      logInfo("");

      let totalToDelete = 0;

      for (const entry of sourceEntries) {
        const artistName = options.albumOnly
          ? path.basename(path.dirname(entry.path))
          : path.basename(entry.path);
        const artistDest = path.join(destination, artistName);

        if (await pathExists(artistDest)) {
          const allSuffixes = await discoverAlbumSuffixes(artistDest);

          const entryOptions = buildPerSourceOptions(options, entry);
          const suffixesToDelete = filterSuffixesToDelete(allSuffixes, entry.path, entryOptions);

          if (suffixesToDelete.length > 0) {
            logInfo(`  ${artistName}:`);
            for (const suffix of suffixesToDelete) {
              logInfo(`    - ${suffix.albumName}-${suffix.suffix}`);
              totalToDelete++;
            }
          }
        }
      }

      if (totalToDelete === 0) {
        logInfo("  (no album copies to delete)");
        return false;
      }

      logInfo("");
      const confirmed = await confirm(`Delete ${totalToDelete} album copies?`);
      if (!confirmed) {
        logInfo("Deletion cancelled");
        return false;
      }

      return true;
    },
  });
}
