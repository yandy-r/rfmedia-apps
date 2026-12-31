/**
 * Shared delete-execution tail for album and filter delete actions.
 *
 * Owns the behaviour copied between `delete-album.ts` and
 * `delete-filter.ts`: resolving source entries, running the mode-specific
 * confirmation preview, opening history/tracking state, aggregating
 * per-source results, printing the multi-source summary and triggering the
 * optional media-server scan. What gets deleted stays in the per-mode
 * executors passed to {@link executeDeleteWithFileInput}.
 */

import path from "node:path";

import { moveToTrash, remove } from "../lib/filesystem.js";
import { createHistorySession, isHistoryEnabled, type HistoryRecorder } from "../lib/history.js";
import { readSourcePaths } from "../lib/input-file.js";
import { formatDryRun, logDebug, logError, logInfo, logSuccess, logWarn } from "../lib/logger.js";
import { formatDeleteSummaryTable } from "../lib/table-format.js";
import {
  initializeDatabase,
  closeDatabase,
  createOperation,
  updateOperationStatus,
  updateOperationCounts,
} from "../lib/db.js";
import { getLoadedConfig } from "../lib/loaded-config.js";
import { resolveUndoDatabasePath } from "../lib/config.js";
import { resolveOptionalScanAdapter } from "../lib/adapters/action-helpers.js";
import type { DbConnection } from "../types/db.js";
import type { DeleteOptions, DeleteResult, PathEntry } from "../types/index.js";

/** A discovered numbered suffix folder eligible for deletion. */
export interface SuffixFolderLike {
  /** Suffix number (e.g. 5 for folder-005) */
  suffixNum: number;
  /** Full path to the folder */
  path: string;
}

/**
 * Filters suffix folders based on delete options (count or range).
 *
 * For --count: Returns the N highest suffixes.
 * For --range: Returns suffixes within the specified range.
 * For --interactive: Returns only suffixes selected by user.
 *
 * @param allSuffixes - All discovered suffix folders (sorted descending)
 * @param source - Source path (for interactive selection lookup)
 * @param options - Delete options with count or range
 * @returns Filtered array of suffixes to delete
 */
export function filterSuffixesToDelete<T extends SuffixFolderLike>(
  allSuffixes: T[],
  source: string,
  options: DeleteOptions,
): T[] {
  // Interactive selection takes precedence over count/range
  if (options.selection) {
    const sourceSelection = options.selection.sourceSelections.get(source);
    if (sourceSelection?.selectedSuffixes) {
      const selectedSet = new Set(sourceSelection.selectedSuffixes);
      return allSuffixes.filter((s) => selectedSet.has(s.path));
    }
  }

  if (options.count !== undefined) {
    return allSuffixes.slice(0, options.count);
  }

  const range = options.cliRange ?? options.configRange;
  if (range) {
    return allSuffixes.filter((s) => s.suffixNum >= range.start && s.suffixNum <= range.end);
  }

  return allSuffixes;
}

/**
 * Deletes a directory with history recording.
 *
 * @param dirPath - Path to the directory to delete
 * @param useTrash - Whether to move to trash instead of permanent delete
 * @param recorder - Optional history recorder for undo support
 * @param dryRun - Whether this is a dry-run preview
 * @returns Result with success status and optional error
 */
export async function deleteDirectory(
  dirPath: string,
  useTrash: boolean,
  recorder?: HistoryRecorder,
  dryRun?: boolean,
): Promise<{ success: boolean; error?: Error }> {
  const dirName = path.basename(dirPath);
  const action = useTrash ? "trash" : "delete";

  if (dryRun) {
    logInfo(formatDryRun(`${action}: ${dirPath}`));
    return { success: true };
  }

  try {
    if (useTrash) {
      await moveToTrash(dirPath);
      if (recorder) {
        await recorder.recordTrash(dirPath);
      }
    } else {
      await remove(dirPath);
      if (recorder) {
        await recorder.recordRemove(dirPath);
      }
    }

    const actionPast = useTrash ? "Moved to trash" : "Deleted";
    logSuccess(`  ${actionPast}: ${dirName}`);
    return { success: true };
  } catch (err) {
    const error = err as Error;
    logWarn(`  Failed to ${action}: ${dirName}: ${error.message}`);
    return { success: false, error };
  }
}

/** Per-mode pieces the shared delete-execution tail delegates to. */
export interface DeleteExecutionTail {
  /** Operation mode recorded in the tracking database (`album` or `filter`). */
  operationMode: "album" | "filter";
  /** Options hash recorded in the tracking database. */
  optionsHash: string;
  /**
   * Mode-specific confirmation preview, run only when neither `--force`
   * nor `--dry-run` is set.
   *
   * @param sourceEntries - Resolved source entries to preview
   * @returns `true` to proceed, `false` to return the empty aggregated result
   */
  preview?: (sourceEntries: PathEntry[]) => Promise<boolean>;
  /**
   * Applies per-source overrides from a file/YAML entry.
   *
   * @param entry - Source entry with optional per-source overrides
   * @returns Options to execute this source with
   */
  buildPerSourceOptions: (entry: PathEntry) => DeleteOptions;
  /**
   * Deletes the copies for one source.
   *
   * @param source - Source path for this entry
   * @param destination - Destination directory
   * @param options - Per-source delete options
   * @param recorder - Optional history recorder for undo support
   * @param db - Optional database connection for tracking removal
   * @returns Result with deleted/skipped/failed counts for this source
   */
  executeSource: (
    source: string,
    destination: string,
    options: DeleteOptions,
    recorder?: HistoryRecorder,
    db?: DbConnection,
  ) => Promise<DeleteResult>;
}

/**
 * Executes a delete with support for file-based input.
 *
 * If `options.file` is provided, reads source paths from the file and
 * processes each one. Otherwise, uses the provided source argument
 * directly. Errors on individual sources are logged but do not stop
 * processing of remaining sources; the final result aggregates all
 * operations.
 *
 * @param source - Source path (used when options.file is not provided)
 * @param destination - Destination directory where copies exist
 * @param options - Delete options including optional file path
 * @param tail - Per-mode preview, per-source options and executor
 * @returns Aggregated result across all sources
 * @throws Error if neither source nor --file is provided, or if the input file has no source paths
 */
export async function executeDeleteWithFileInput(
  source: string | undefined,
  destination: string,
  options: DeleteOptions,
  tail: DeleteExecutionTail,
): Promise<DeleteResult> {
  let sourceEntries: PathEntry[];

  if (options.cliSourceEntries && options.cliSourceEntries.length > 0) {
    sourceEntries = options.cliSourceEntries;
  } else if (options.file) {
    sourceEntries = await readSourcePaths(options.file);

    if (sourceEntries.length === 0) {
      throw new Error(`No source paths found in file: ${options.file}`);
    }
  } else if (source) {
    sourceEntries = [{ path: source }];
  } else {
    throw new Error("Either source argument or --file option is required");
  }

  // Aggregated result
  const aggregatedResult: DeleteResult = {
    source: options.file ?? source ?? "",
    deleted: 0,
    skipped: 0,
    trackingRemoved: 0,
    failed: [],
  };

  // Preview all deletions first (if not --force and not --dry-run)
  if (!options.force && !options.dryRun && tail.preview) {
    const proceed = await tail.preview(sourceEntries);
    if (!proceed) {
      return aggregatedResult;
    }
  }

  const config = getLoadedConfig();
  const recordHistory = !options.dryRun && isHistoryEnabled();
  const updateTracking = !options.dryRun && !options.keepTracking;
  const db =
    recordHistory || updateTracking
      ? await initializeDatabase(options.trackingDatabase ?? resolveUndoDatabasePath(config))
      : undefined;
  let operationId: number | undefined;
  let recorder: HistoryRecorder | undefined;

  try {
    if (db && updateTracking) {
      const inputFile = options.file ?? "cli";

      operationId = createOperation(db, {
        command: "delete",
        mode: tail.operationMode,
        inputFile,
        optionsHash: tail.optionsHash,
        ratingKey: null,
        rangeKey: options.cliRange ? `${options.cliRange.start}-${options.cliRange.end}` : null,
        convertKey: null,
        totalSources: sourceEntries.length,
      });
      logDebug(`Created operation record #${operationId}`);
    }

    if (db && recordHistory) {
      recorder = await createHistorySession("delete", db);
      logDebug(`History session started: ${recorder.getId()}`);
    }

    for (const entry of sourceEntries) {
      try {
        const entryOptions = tail.buildPerSourceOptions(entry);

        const result = await tail.executeSource(
          entry.path,
          destination,
          entryOptions,
          recorder,
          db,
        );

        aggregatedResult.deleted += result.deleted;
        aggregatedResult.skipped += result.skipped;
        aggregatedResult.trackingRemoved += result.trackingRemoved;
        aggregatedResult.failed.push(...result.failed);
      } catch (err) {
        const error = err as Error;
        logError(`Failed to process source: ${entry.path}`);
        logError(`  ${error.message}`);
        aggregatedResult.failed.push({
          path: entry.path,
          message: error.message,
        });
      }

      if (sourceEntries.length > 1) {
        console.error("");
      }
    }
  } finally {
    try {
      if (recorder) {
        await recorder.close();
        logDebug(
          `History session closed: ${recorder.getId()} (${recorder.getOperationCount()} operations)`,
        );
      }

      // Update operation status before closing database
      if (db && operationId !== undefined) {
        const failedCount = aggregatedResult.failed.length;
        const processedCount = sourceEntries.length - failedCount;

        const status: "completed" | "failed" | "partial" =
          failedCount > 0 ? (processedCount > 0 ? "partial" : "failed") : "completed";

        updateOperationCounts(db, operationId, {
          totalSources: sourceEntries.length,
          completedCount: processedCount,
          failedCount: failedCount,
        });
        updateOperationStatus(db, operationId, status);
        logDebug(`Updated operation #${operationId} status to: ${status}`);
      }
    } finally {
      if (db) {
        closeDatabase(db);
      }
    }
  }

  if (sourceEntries.length > 1) {
    console.error("");
    console.error("Delete Summary");
    console.error("");

    const summaryOutput = formatDeleteSummaryTable({
      sourcesProcessed: sourceEntries.length,
      deleted: aggregatedResult.deleted,
      trackingRemoved: aggregatedResult.trackingRemoved,
      failed: aggregatedResult.failed.length,
    });

    console.error(summaryOutput);
    console.error("");
  }

  // Trigger media server scan after deletion (if configured and not dry-run).
  const { adapter: mediaServerAdapter, libraryName } = resolveOptionalScanAdapter({
    plexUrl: options.plexUrl,
    plexToken: options.plexToken,
    plexLibrary: options.plexLibrary,
    plexScan: options.plexScan,
    plexPerSource: options.plexPerSource,
  });

  if (mediaServerAdapter?.capabilities.scan && !options.dryRun && aggregatedResult.deleted > 0) {
    logInfo(""); // Empty line for readability
    const scanResult = await mediaServerAdapter.scan.trigger();
    if (scanResult.success) {
      logSuccess(`Plex library scan triggered: ${scanResult.libraryName ?? "all libraries"}`);
    } else {
      logWarn(`Plex scan failed: ${scanResult.message}`);
    }
  } else if (
    mediaServerAdapter?.capabilities.scan &&
    options.dryRun &&
    aggregatedResult.deleted > 0
  ) {
    logInfo(""); // Empty line for readability
    logInfo(formatDryRun(`trigger Plex scan: ${libraryName ?? "all libraries"}`));
  }

  return aggregatedResult;
}
