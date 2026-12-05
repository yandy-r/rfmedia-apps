/**
 * Completed source tracking for rfmedia CLI.
 *
 * Provides idempotent operation support by tracking which sources have been
 * successfully processed in SQLite. This enables:
 * - Resuming interrupted operations
 * - Skipping already-processed sources
 * - Tracking failed sources separately
 */

import path from "node:path";

import { logDebug } from "./logger.js";
import { normalizePath } from "./filesystem.js";
import { formatSuffix } from "./range.js";
import type { CopyOptions, CopyRange } from "../types/index.js";
import type {
  TrackingOptionsHash,
  TrackingConfig,
  TrackingState,
  TrackingStats,
  TimingStats,
} from "../types/tracking.js";
import type { DbConnection } from "../types/db.js";
import {
  createOperation,
  findOperation,
  getCompletedSources,
  getFailedSources,
  recordCompleted as dbRecordCompleted,
  recordFailed as dbRecordFailed,
  recordCompletedAlbumCopy as dbRecordCompletedAlbumCopy,
  getCompletedAlbumCopies,
  getCompletedAlbumCopiesUnderPath,
} from "./db.js";

/**
 * Builds an options hash from copy options for identifying SQLite operations.
 *
 * The hash format is human-readable and deterministic:
 * - Album mode: `album-{range}` or `album` (no range)
 * - Filter mode: `filter-{rating}-{range?}-{convert?}`
 *
 * @param options - Copy options to build hash from
 * @returns Options hash object
 */
export function buildOptionsHash(options: CopyOptions): TrackingOptionsHash {
  const hash: TrackingOptionsHash = {
    mode: options.mode.type,
  };

  if (options.mode.type === "album") {
    const range = options.mode.range;
    hash.rangeKey = `${formatSuffix(range.start, range.padWidth)}-${formatSuffix(range.end, range.padWidth)}`;
  } else {
    // Filter mode
    const rating = options.mode.rating;

    // Rating key
    if (rating.minStars !== undefined) {
      hash.ratingKey = `s${rating.minStars}`;
    } else if (rating.minRating !== undefined) {
      hash.ratingKey = `r${rating.minRating}`;
    }

    // Filter name (for smart filters)
    if (rating.filterName) {
      hash.filterName = rating.filterName;
    }

    // Range key (filter mode can also have range)
    if (rating.range) {
      hash.rangeKey = `${formatSuffix(rating.range.start, rating.range.padWidth)}-${formatSuffix(rating.range.end, rating.range.padWidth)}`;
    }
  }

  // Conversion format
  if (options.convertFormat) {
    hash.convertKey = options.convertFormat;
  }

  return hash;
}

/**
 * Formats an options hash as an operation identifier.
 *
 * @param hash - Options hash to format
 * @returns Formatted string for use as an operation identifier
 *
 * @example
 * // Album mode with range
 * formatOptionsHash({ mode: 'album', rangeKey: '001-010' })
 * // Returns: 'album-001-010'
 *
 * @example
 * // Filter mode with rating and conversion
 * formatOptionsHash({ mode: 'filter', ratingKey: 'r80', convertKey: 'mp3' })
 * // Returns: 'filter-r80-mp3'
 *
 * @example
 * // Filter mode with smart filter name
 * formatOptionsHash({ mode: 'filter', filterName: 'liked' })
 * // Returns: 'filter-liked'
 */
export function formatOptionsHash(hash: TrackingOptionsHash): string {
  const parts: string[] = [hash.mode];

  if (hash.filterName) {
    parts.push(hash.filterName);
  }

  if (hash.ratingKey) {
    parts.push(hash.ratingKey);
  }

  if (hash.rangeKey) {
    parts.push(hash.rangeKey);
  }

  if (hash.convertKey) {
    parts.push(hash.convertKey);
  }

  return parts.join("-");
}

export function loadTrackingState({ db, operationId }: TrackingConfig): TrackingState {
  const completed = new Set<string>();
  const failed = new Set<string>();

  // Load completed sources
  const completedPaths = getCompletedSources(db, operationId);
  for (const p of completedPaths) {
    completed.add(normalizePath(p));
  }
  logDebug(`Loaded ${completed.size} completed path(s) from database operation ${operationId}`);

  // Load failed sources
  const failedSources = getFailedSources(db, operationId);
  for (const f of failedSources) {
    failed.add(normalizePath(f.source_path));
  }
  logDebug(`Loaded ${failed.size} failed path(s) from database operation ${operationId}`);

  return { completed, failed };
}

/**
 * Loads granular album copy tracking state for a specific source.
 *
 * This is called on-demand when processing a source with per-path ranges,
 * to determine which suffixes have already been completed.
 *
 * When ratingKey is provided, only loads copies matching that rating filter.
 * This enables rating-aware tracking where different rating filters (e.g., r50 vs r80)
 * are tracked independently.
 *
 * @param db - Database connection
 * @param operationId - Operation ID
 * @param sourcePath - Source directory path
 * @param ratingKey - Rating filter key (undefined = all, null = no filter, string = specific filter)
 * @returns Map of album name to set of completed suffixes
 */
export function loadCompletedAlbumCopiesForSource(
  db: DbConnection,
  operationId: number,
  sourcePath: string,
  ratingKey?: string | null,
): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  const normalized = normalizePath(sourcePath);

  const copies = getCompletedAlbumCopies(db, operationId, normalized, ratingKey);

  for (const copy of copies) {
    if (!result.has(copy.album_name)) {
      result.set(copy.album_name, new Set());
    }
    result.get(copy.album_name)!.add(copy.suffix);
  }

  const totalCopies = copies.length;
  const albumCount = result.size;
  const ratingPart = ratingKey !== undefined ? ` (rating: ${ratingKey ?? "none"})` : "";
  logDebug(
    `Loaded ${totalCopies} completed album copies across ${albumCount} albums for ${sourcePath}${ratingPart}`,
  );

  return result;
}

/**
 * Loads all completed album copies under a library root path.
 *
 * Returns a two-level map: artistPath -> albumName -> Set of completed suffixes.
 * This handles the consistent data format where source_path is always the artist folder
 * and album_name is always just the album name.
 *
 * Also handles legacy format where source_path is the library root and album_name
 * contains "artist/album" by splitting the album_name.
 *
 * @param db - Database connection
 * @param operationId - Operation ID
 * @param libraryRoot - Library root path (e.g., /data/media/music)
 * @param ratingKey - Rating filter key (undefined = all, null = no filter, string = specific filter)
 * @returns Map of artist path to Map of album name to set of completed suffixes
 */
export function loadCompletedAlbumCopiesForLibraryRoot(
  db: DbConnection,
  operationId: number,
  libraryRoot: string,
  ratingKey?: string | null,
): Map<string, Map<string, Set<string>>> {
  const result = new Map<string, Map<string, Set<string>>>();
  const normalizedRoot = normalizePath(libraryRoot);

  const copies = getCompletedAlbumCopiesUnderPath(db, operationId, normalizedRoot, ratingKey);

  for (const copy of copies) {
    let artistPath: string;
    let albumName: string;

    if (copy.source_path === normalizedRoot) {
      // Legacy format: source_path is library root, album_name is "artist/album"
      const slashIdx = copy.album_name.indexOf("/");
      if (slashIdx > 0) {
        const artistFolder = copy.album_name.substring(0, slashIdx);
        albumName = copy.album_name.substring(slashIdx + 1);
        artistPath = path.join(normalizedRoot, artistFolder);
      } else {
        // No slash in album_name, use as-is (shouldn't happen in normal usage)
        artistPath = normalizedRoot;
        albumName = copy.album_name;
      }
    } else {
      // New consistent format: source_path is artist folder, album_name is just album
      artistPath = copy.source_path;
      albumName = copy.album_name;
    }

    if (!result.has(artistPath)) {
      result.set(artistPath, new Map());
    }
    const artistMap = result.get(artistPath)!;

    if (!artistMap.has(albumName)) {
      artistMap.set(albumName, new Set());
    }
    artistMap.get(albumName)!.add(copy.suffix);
  }

  const totalCopies = copies.length;
  const artistCount = result.size;
  const ratingPart = ratingKey !== undefined ? ` (rating: ${ratingKey ?? "none"})` : "";
  logDebug(
    `Loaded ${totalCopies} completed album copies across ${artistCount} artists under ${libraryRoot}${ratingPart}`,
  );

  return result;
}

/**
 * Gets pending suffixes for an album based on the requested range.
 *
 * Compares the requested suffixes against the already completed suffixes
 * to determine which ones still need processing.
 *
 * @param completedSuffixes - Set of already completed suffixes for this album
 * @param range - The range of suffixes being requested
 * @returns Array of suffix strings that still need processing
 */
export function getPendingSuffixes(completedSuffixes: Set<string>, range: CopyRange): string[] {
  const pending: string[] = [];

  for (let i = range.start; i <= range.end; i++) {
    const suffix = formatSuffix(i, range.padWidth);
    if (!completedSuffixes.has(suffix)) {
      pending.push(suffix);
    }
  }

  return pending;
}

/**
 * Checks if a source path has any pending work for the given range and rating.
 *
 * Returns true if ANY suffix in the range is not completed for ANY album.
 * This is used by range-aware filtering to determine whether a source should
 * be processed when using granular tracking.
 *
 * @param db - Database connection
 * @param operationId - Operation ID
 * @param sourcePath - Source directory path
 * @param range - Range to check (e.g., 001-020)
 * @param ratingKey - Rating key (e.g., "r50", "s3", null)
 * @returns true if there's pending work, false if fully completed
 */
export async function hasSourcePendingWorkForRange(
  db: DbConnection,
  operationId: number,
  sourcePath: string,
  range: CopyRange,
  ratingKey?: string | null,
): Promise<boolean> {
  // Load all completed album copies for this source + rating
  const completedAlbumCopies = loadCompletedAlbumCopiesForSource(
    db,
    operationId,
    sourcePath,
    ratingKey,
  );

  // If no completed albums at all, definitely has pending work
  if (completedAlbumCopies.size === 0) {
    return true;
  }

  // Generate expected suffixes for the range
  const expectedSuffixes = new Set<string>();
  for (let i = range.start; i <= range.end; i++) {
    expectedSuffixes.add(formatSuffix(i, range.padWidth));
  }

  // Check each album - if ANY album has missing suffixes, return true
  for (const [albumName, completedSuffixes] of completedAlbumCopies.entries()) {
    for (const expectedSuffix of expectedSuffixes) {
      if (!completedSuffixes.has(expectedSuffix)) {
        // Found a pending suffix
        logDebug(
          `Source ${sourcePath} has pending work: ${albumName}-${expectedSuffix} not completed`,
        );
        return true;
      }
    }
  }

  // All suffixes for all albums are completed
  logDebug(`Source ${sourcePath} is fully completed for range ${range.start}-${range.end}`);
  return false;
}

/** Finds the matching SQLite operation or starts a new one when reset is requested. */
export function initializeTracking(
  db: DbConnection,
  inputFile: string,
  options: CopyOptions,
): TrackingConfig {
  const hash = buildOptionsHash(options);
  const optionsHash = formatOptionsHash(hash);
  const mode = options.mode.type;
  if (!options.resetCompleted) {
    const existing = findOperation(db, { inputFile, optionsHash, mode });
    if (existing) {
      logDebug(`Reusing existing operation ${existing.id}: ${existing.command} (${optionsHash})`);
      return { db, operationId: existing.id };
    }
  }

  const operationId = createOperation(db, {
    command: "copy",
    mode,
    inputFile,
    optionsHash,
    ratingKey: hash.ratingKey ?? null,
    rangeKey: hash.rangeKey ?? null,
    convertKey: hash.convertKey ?? null,
  });
  logDebug(`Created new operation ${operationId} for tracking`);
  return { db, operationId };
}

export function recordCompleted(config: TrackingConfig, sourcePath: string): void {
  dbRecordCompleted(config.db, config.operationId, normalizePath(sourcePath));
}

export function recordCompletedAlbumCopy(
  config: TrackingConfig,
  sourcePath: string,
  albumName: string,
  suffix: string,
  ratingKey?: string | null,
): void {
  dbRecordCompletedAlbumCopy(
    config.db,
    config.operationId,
    normalizePath(sourcePath),
    albumName,
    suffix,
    ratingKey,
  );
}

export function recordFailed(config: TrackingConfig, sourcePath: string, error: string): void {
  dbRecordFailed(config.db, config.operationId, normalizePath(sourcePath), error);
}

/**
 * Checks if a source path is already completed.
 *
 * @param state - Current tracking state
 * @param sourcePath - Path to check
 * @returns true if the source is already completed
 */
export function isSourceCompleted(state: TrackingState, sourcePath: string): boolean {
  const normalized = normalizePath(sourcePath);
  return state.completed.has(normalized);
}

/**
 * Filters a list of source paths to only pending (not completed) ones.
 *
 * @param paths - Array of source paths to filter
 * @param state - Current tracking state
 * @returns Object with pending paths array and count of skipped paths
 */
export function filterPendingSources(
  paths: string[],
  state: TrackingState,
): { pending: string[]; skipped: number } {
  const pending: string[] = [];
  let skipped = 0;

  for (const p of paths) {
    if (isSourceCompleted(state, p)) {
      logDebug(`Skipping completed source: ${p}`);
      skipped++;
    } else {
      pending.push(p);
    }
  }

  return { pending, skipped };
}

/**
 * Creates initial tracking stats for an operation.
 *
 * @param totalSources - Total number of sources to process
 * @returns Initial TrackingStats object
 */
export function createTrackingStats(totalSources: number): TrackingStats {
  return {
    totalSources,
    processed: 0,
    skippedCompleted: 0,
    failed: 0,
    startTime: Date.now(),
  };
}

/**
 * Calculates timing statistics from tracking stats.
 *
 * @param stats - Tracking statistics
 * @returns Timing information including formatted duration
 */
export function calculateTimingStats(stats: TrackingStats): TimingStats {
  const endTime = stats.endTime ?? Date.now();
  const elapsedMs = endTime - stats.startTime;

  // Format elapsed time
  const totalSeconds = Math.floor(elapsedMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  let elapsedFormatted: string;
  if (minutes > 0) {
    elapsedFormatted = `${minutes}m ${seconds}s`;
  } else {
    elapsedFormatted = `${seconds}s`;
  }

  // Calculate sources per minute
  const sourcesProcessed = stats.processed + stats.failed;
  const sourcesPerMinute = elapsedMs > 0 ? (sourcesProcessed / elapsedMs) * 60000 : 0;

  return {
    elapsedMs,
    elapsedFormatted,
    sourcesPerMinute,
  };
}
