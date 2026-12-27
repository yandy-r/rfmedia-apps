/**
 * M3U playlist file utilities for rfmedia CLI.
 *
 * Provides functions to write M3U/M3U8 playlist files:
 * - Uses .m3u8 extension to indicate UTF-8 encoding
 * - Supports extended M3U format with #EXTINF metadata
 * - Handles relative and absolute path modes
 * - Gracefully handles missing metadata
 */

import { dirname, basename, relative } from "node:path";
import { writeFile } from "node:fs/promises";

import { ensureDir } from "./filesystem.js";
import { logDebug } from "./logger.js";
import type { M3UTrackInfo } from "../types/playlist.js";

/**
 * Options for writing an M3U playlist file.
 */
export interface WriteM3UOptions {
  /** Output file path for the playlist */
  outputPath: string;
  /** Array of tracks to include in the playlist */
  tracks: M3UTrackInfo[];
  /** If true, use paths relative to baseDir; otherwise use absolute paths */
  relativePaths?: boolean;
  /** Base directory for computing relative paths (required if relativePaths is true) */
  baseDir?: string;
}

/**
 * Result from writing an M3U playlist file.
 */
export interface WriteM3UResult {
  /** Whether the write operation succeeded */
  success: boolean;
  /** Number of tracks written to the playlist */
  trackCount: number;
  /** Path where the playlist was written */
  outputPath: string;
}

/**
 * Converts a duration in milliseconds to integer seconds for EXTINF.
 *
 * @param durationMs - Duration in milliseconds (optional)
 * @returns Duration in seconds, or 0 if not provided
 */
function toExtInfSeconds(durationMs?: number): number {
  if (durationMs === undefined || durationMs <= 0) {
    return 0;
  }
  return Math.round(durationMs / 1000);
}

/**
 * Extracts a title from a file path when no metadata title is available.
 * Uses the filename without extension.
 *
 * @param filePath - Path to the audio file
 * @returns Filename without extension
 */
function titleFromFilename(filePath: string): string {
  const filename = basename(filePath);
  const lastDot = filename.lastIndexOf(".");
  if (lastDot > 0) {
    return filename.substring(0, lastDot);
  }
  return filename;
}

/**
 * Formats track info for the EXTINF line.
 * Format: #EXTINF:duration,artist - title
 *
 * @returns Formatted EXTINF line without the leading #EXTINF:
 */
function formatExtInf(track: M3UTrackInfo): string {
  const duration = toExtInfSeconds(track.durationMs);
  const title = track.title ?? titleFromFilename(track.filePath);
  const artist = track.artist;

  if (artist) {
    return `${duration},${artist} - ${title}`;
  }
  return `${duration},${title}`;
}

/**
 * Writes an M3U playlist file with the specified tracks.
 *
 * Creates a UTF-8 encoded M3U8 playlist file with:
 * - #EXTM3U header
 * - #EXTINF metadata for each track (duration, artist, title)
 * - File paths (relative or absolute based on options)
 *
 * @param options - Write options including output path, tracks, and path mode
 * @returns Result with success status, track count, and output path
 * @throws Error if directory creation or file write fails
 *
 * @example
 * const result = await writeM3UPlaylist({
 *   outputPath: '/playlists/favorites.m3u8',
 *   tracks: [
 *     { filePath: '/music/song1.flac', title: 'Song One', artist: 'Artist', durationMs: 180000 }
 *   ],
 *   relativePaths: false
 * });
 */
export async function writeM3UPlaylist(options: WriteM3UOptions): Promise<WriteM3UResult> {
  const { outputPath, tracks, relativePaths = false, baseDir } = options;

  const parentDir = dirname(outputPath);
  await ensureDir(parentDir);

  const lines: string[] = ["#EXTM3U"];

  for (const track of tracks) {
    const extInf = formatExtInf(track);
    lines.push(`#EXTINF:${extInf}`);

    let trackPath = track.filePath;
    if (relativePaths && baseDir) {
      trackPath = relative(baseDir, track.filePath);
    }
    lines.push(trackPath);
  }

  const content = lines.join("\n") + "\n";
  await writeFile(outputPath, content, "utf-8");

  logDebug(`Wrote M3U playlist with ${tracks.length} tracks to ${outputPath}`);

  return {
    success: true,
    trackCount: tracks.length,
    outputPath,
  };
}
