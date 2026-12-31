/**
 * Filter mode delete logic for rfmedia CLI.
 *
 * Implements deletion of filter-mode copied content (e.g., liked-songs folders).
 * Handles both album-mode filtered copies (Artist/Album-001, Album-002) and
 * flat-mode filtered copies (Artist/liked-songs/track.mp3).
 *
 * Supports:
 * - Reverse order processing for ranges (highest suffixes first)
 * - Database tracking removal (unless --keep-tracking)
 * - Trash mode (move to trash instead of permanent delete)
 * - History recording for undo support
 * - Dry-run preview
 */

import path from "node:path";

import { pathExists } from "../lib/filesystem.js";
import type { HistoryRecorder } from "../lib/history.js";
import { isJsonMode, logDebug, logWarn } from "../lib/logger.js";
import { listNumberedSuffixDirs } from "../lib/range.js";
import { withSpinner } from "@rfmedia/common/progress";
import { confirm } from "../lib/prompt.js";
import { deleteCompletedAlbumCopyByPath } from "../lib/db.js";
import { getLoadedConfig } from "../lib/loaded-config.js";
import {
  deleteDirectory,
  executeDeleteWithFileInput,
  filterSuffixesToDelete,
} from "./delete-execution.js";
import type { DbConnection } from "../types/db.js";
import type {
  DeleteOptions,
  DeleteResult,
  RatingFilter,
  PathEntry,
  SmartFilter,
} from "../types/index.js";

/**
 * Builds per-source options by applying YAML per-source overrides.
 *
 * Per-source values (from YAML --paths) take precedence over CLI options.
 * Handles: filterName, outputFolder, convertFormat, count, range
 *
 * @param baseOptions - Base options from CLI/config
 * @param entry - Source entry with optional per-source overrides
 * @returns Modified options with per-source values applied
 */
function buildPerSourceOptions(baseOptions: DeleteOptions, entry: PathEntry): DeleteOptions {
  if (
    !entry.filterName &&
    !entry.outputFolder &&
    !entry.convertFormat &&
    entry.count === undefined &&
    !entry.range
  ) {
    return baseOptions;
  }

  let options = { ...baseOptions };

  // Apply per-source count (takes priority over CLI count)
  if (entry.count !== undefined && baseOptions.count === undefined) {
    options = { ...options, count: entry.count };
    logDebug(`Per-source count: ${entry.count}`);
  }

  // Apply per-source range (takes priority over CLI range if no count)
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

  // Apply per-source filter and outputFolder (only in filter mode)
  if (options.mode.type === "filter") {
    const baseRating = options.mode.rating;
    let modifiedRating = baseRating;

    if (entry.filterName) {
      const config = getLoadedConfig();
      const availableFilters = config.filters ?? {};
      const smartFilter = availableFilters[entry.filterName] as SmartFilter | undefined;

      if (smartFilter) {
        modifiedRating = {
          ...modifiedRating,
          smartFilter,
          filterName: entry.filterName,
          // Clear legacy rating options when using smart filter
          minStars: undefined,
          minRating: undefined,
        };
        logDebug(`Per-source filter: ${entry.filterName}`);
      } else {
        // This should not happen as we validate in the command layer, but handle gracefully
        logWarn(`Filter "${entry.filterName}" not found for ${entry.path}, using default`);
      }
    }

    if (entry.outputFolder) {
      modifiedRating = { ...modifiedRating, outputFolder: entry.outputFolder };
      logDebug(`Per-source outputFolder: ${entry.outputFolder}`);
    }

    if (modifiedRating !== baseRating) {
      options = { ...options, mode: { type: "filter", rating: modifiedRating } };
    }
  }

  return options;
}

/**
 * Suffix folder information.
 */
interface SuffixFolder {
  /** Suffix number (e.g., 5 for folder-005) */
  suffixNum: number;
  /** Formatted suffix string (e.g., "005") */
  suffix: string;
  /** Full path to the folder */
  path: string;
  /** Base name without suffix */
  baseName: string;
}

/**
 * Discovers numbered output folders in a destination directory.
 *
 * For album mode filter: looks for Album-001, Album-002, etc.
 * For flat mode filter: looks for liked-songs-001, liked-songs-002, etc.
 *
 * @param destDir - Directory to scan
 * @param outputFolder - Base output folder name (e.g., "liked-songs")
 * @returns Array of suffix folders, sorted descending by suffix number
 */
async function discoverSuffixFolders(
  destDir: string,
  outputFolder?: string,
): Promise<SuffixFolder[]> {
  const scanOperation = async (): Promise<SuffixFolder[]> => {
    if (!(await pathExists(destDir))) {
      return [];
    }

    return (await listNumberedSuffixDirs(destDir))
      .filter(({ baseName }) => !outputFolder || baseName === outputFolder)
      .map(({ suffixNum, suffix, path, baseName }) => ({ suffixNum, suffix, path, baseName }))
      .sort((a, b) => b.suffixNum - a.suffixNum);
  };

  if (isJsonMode()) {
    return scanOperation();
  }

  return withSpinner(`Scanning output folders in ${path.basename(destDir)}`, scanOperation);
}

/**
 * Discovers album folders with numbered suffixes (for album-mode filter).
 *
 * Scans for directories matching the pattern `AlbumName-XXX` where XXX is 3+ digits.
 *
 * @param artistDir - Path to the artist directory in destination
 * @returns Array of suffix folders grouped by album, sorted descending by suffix
 */
async function discoverAlbumSuffixFolders(artistDir: string): Promise<Map<string, SuffixFolder[]>> {
  const albumMap = new Map<string, SuffixFolder[]>();

  if (!(await pathExists(artistDir))) {
    return albumMap;
  }

  for (const { baseName, suffixNum, suffix, path } of await listNumberedSuffixDirs(artistDir)) {
    const folders = albumMap.get(baseName) ?? [];
    folders.push({ suffixNum, suffix, path, baseName });
    albumMap.set(baseName, folders);
  }

  for (const folders of albumMap.values()) {
    folders.sort((a, b) => b.suffixNum - a.suffixNum);
  }

  return albumMap;
}

/**
 * Executes filter mode delete operation for a single source.
 *
 * Handles two scenarios:
 * 1. Album-mode filter: Deletes Artist/Album-001, Album-002 folders
 * 2. Flat-mode filter: Deletes Artist/liked-songs or Artist/liked-songs-001 folders
 *
 * @param source - Source path (artist folder)
 * @param destination - Destination directory containing artist folders
 * @param options - Delete options
 * @param recorder - Optional history recorder for undo support
 * @param db - Optional database connection for tracking removal
 * @returns Result with deleted/skipped/failed counts
 */
export async function executeFilterDelete(
  source: string,
  destination: string,
  options: DeleteOptions,
  recorder?: HistoryRecorder,
  db?: DbConnection,
): Promise<DeleteResult> {
  if (options.mode.type !== "filter") {
    throw new Error("executeFilterDelete requires filter mode options");
  }

  const filter: RatingFilter = options.mode.rating;
  const { albumOnly, dryRun, useTrash, keepTracking } = options;

  const result: DeleteResult = {
    source,
    deleted: 0,
    skipped: 0,
    trackingRemoved: 0,
    failed: [],
  };

  const artistName = albumOnly ? path.basename(path.dirname(source)) : path.basename(source);

  const artistDest = path.join(destination, artistName);

  if (!(await pathExists(artistDest))) {
    logWarn(`Artist destination does not exist: ${artistDest}`);
    return result;
  }

  // Processing artist (logging suppressed)

  if (filter.albumMode) {
    // Album-mode filter: look for Album-001, Album-002, etc.
    const albumSuffixMap = await discoverAlbumSuffixFolders(artistDest);

    if (albumSuffixMap.size === 0) {
      return result;
    }

    // Found numbered copies (logging suppressed)

    for (const [albumName, allSuffixes] of albumSuffixMap) {
      const suffixesToDelete = filterSuffixesToDelete(allSuffixes, source, options);

      if (suffixesToDelete.length === 0) {
        continue;
      }

      // Deleting copies (logging suppressed)

      for (const suffix of suffixesToDelete) {
        const deleteResult = await deleteDirectory(suffix.path, useTrash, recorder, dryRun);

        if (deleteResult.success) {
          result.deleted++;

          // Remove tracking entries (unless --keep-tracking)
          // This removes from ALL operations to ensure re-copy works
          if (!keepTracking && db && !dryRun) {
            // Album name is just the album folder name (source identifies artist)
            const trackingDeleted = deleteCompletedAlbumCopyByPath(
              db,
              source,
              albumName,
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
    }
  } else {
    // Flat-mode filter: look for outputFolder or outputFolder-XXX
    const outputFolder = filter.outputFolder;
    const outputFolderPath = path.join(artistDest, outputFolder);

    if (await pathExists(outputFolderPath)) {
      // If we have a range/count, this shouldn't match - skip it
      const hasRange = options.cliRange !== undefined || options.configRange !== undefined;
      const hasCount = options.count !== undefined;

      if (!hasRange && !hasCount) {
        const deleteResult = await deleteDirectory(outputFolderPath, useTrash, recorder, dryRun);

        if (deleteResult.success) {
          result.deleted++;
        } else {
          result.failed.push({
            path: outputFolderPath,
            message: deleteResult.error?.message ?? "Unknown error",
            code: (deleteResult.error as NodeJS.ErrnoException)?.code,
          });
        }
      }
    }

    const suffixFolders = await discoverSuffixFolders(artistDest, outputFolder);

    if (suffixFolders.length > 0) {
      // Found numbered copies (logging suppressed)

      const suffixesToDelete = filterSuffixesToDelete(suffixFolders, source, options);

      for (const suffix of suffixesToDelete) {
        const deleteResult = await deleteDirectory(suffix.path, useTrash, recorder, dryRun);

        if (deleteResult.success) {
          result.deleted++;
        } else {
          result.failed.push({
            path: suffix.path,
            message: deleteResult.error?.message ?? "Unknown error",
            code: (deleteResult.error as NodeJS.ErrnoException)?.code,
          });
        }
      }
    }

    // Result summary (logging suppressed)
  }

  // Per-source summary suppressed - rely on multi-source summary table
  return result;
}

/**
 * Executes filter delete with support for file-based input.
 *
 * If `options.file` is provided, reads source paths from the file and processes
 * each one. Otherwise, uses the provided source argument directly.
 *
 * @param source - Source path (used when options.file is not provided)
 * @param destination - Destination directory where output folders exist
 * @param options - Delete options including optional file path
 * @returns Aggregated result across all sources
 */
export async function executeFilterDeleteWithFileInput(
  source: string | undefined,
  destination: string,
  options: DeleteOptions,
): Promise<DeleteResult> {
  return executeDeleteWithFileInput(source, destination, options, {
    operationMode: "filter",
    optionsHash: `delete-filter-${options.mode.type}-${options.cliRange ? `${options.cliRange.start}-${options.cliRange.end}` : "all"}`,
    buildPerSourceOptions: (entry) => buildPerSourceOptions(options, entry),
    executeSource: (entrySource, entryDestination, entryOptions, recorder, db) =>
      executeFilterDelete(entrySource, entryDestination, entryOptions, recorder, db),
    preview: async (sourceEntries) => {
      console.error("");
      console.error("Items will be deleted from the following artists:");
      console.error("");

      for (const entry of sourceEntries) {
        const artistName = options.albumOnly
          ? path.basename(path.dirname(entry.path))
          : path.basename(entry.path);
        console.error(`  - ${artistName}`);
      }

      console.error("");
      const confirmed = await confirm(`Proceed with deletion?`);
      if (!confirmed) {
        console.error("Deletion cancelled");
        return false;
      }

      return true;
    },
  });
}
