import * as z from "zod";
import {
  block,
  boolean,
  expected,
  integerBetween,
  nonNegativeInteger,
  numberBetween,
  oneOf,
  positiveInteger,
  showValue,
  starRating,
  text,
} from "./primitives.js";
import { templated } from "./template.js";

/** Supported audio conversion formats. */
export const CONVERT_FORMATS = ["alac", "mp3", "aac", "opus"] as const;

/** Strategies for handling file conflicts. */
export const CONFLICT_STRATEGIES = ["skip", "overwrite", "rename", "ask"] as const;

const TRACK_RANGE = /^(\d+)-(\d+)$/u;

/** A track range such as `001-010`. */
const trackRange = z
  .string({
    error: expected((path, input) => `Expected string for ${path}, got ${typeof input}`),
  })
  .refine((value) => TRACK_RANGE.test(value), {
    abort: true,
    error: expected(
      (path, input) =>
        `Expected range format "START-END" (e.g., "001-010") for ${path}, got "${showValue(input)}"`,
    ),
  })
  .refine(
    (value) => {
      const [, start, end] = TRACK_RANGE.exec(value)!;
      return Number(start) <= Number(end);
    },
    {
      error: expected(
        (path, input) => `Range start must be <= end for ${path}, got "${showValue(input)}"`,
      ),
    },
  );

/** Defaults for the copy command. */
export const copySchema = block({
  /** Output folder name for filter mode (default: "liked-songs") */
  outputFolder: templated(text(), "liked-songs"),
  /** Use hardlinks instead of file copies */
  hardlink: templated(boolean(), false),
  /** Overwrite existing copies even if complete */
  force: templated(boolean(), false),
  /** Strategy for handling file conflicts (skip, overwrite, rename, ask) */
  conflictStrategy: oneOf("conflict strategy", CONFLICT_STRATEGIES).optional(),
  /** Audio conversion format (alac, mp3, aac, opus) */
  convertFormat: templated(oneOf("convert format", CONVERT_FORMATS), null),
  /** Number of parallel workers for processing */
  workers: templated(positiveInteger(), 4),
  /** Show visual progress bar with ETA */
  progress: templated(boolean(), true),
  /** Treat source as single album (not artist folder) */
  albumOnly: templated(boolean(), false),
  /** Keep album subfolders in filter mode output */
  preserveStructure: templated(boolean(), false),
  /** Preserve album folders with only liked tracks */
  albumMode: templated(boolean(), false),
  /** Track completed sources in sidecar file for resume support */
  trackCompleted: templated(boolean(), false),
  /**
   * Minimum star rating (1.0-5.0, half stars allowed) for filter mode.
   * Precision is limited by audio format (MP3 POPM: ~0.02 stars, FLAC: arbitrary).
   */
  minStars: templated(starRating(), null),
  /** Minimum rating (0-100) for filter mode */
  minRating: templated(integerBetween(0, 100), null),
  /** Delete files from destination when rating falls below threshold (default: true) */
  deleteDowngraded: templated(boolean(), true),
  /**
   * Default range for album mode (e.g., "001-005").
   * Used as lowest priority fallback when neither CLI --range nor per-path range is specified.
   */
  range: templated(trackRange, null),
  /** Minimum track duration in seconds (CLI accepts MM:SS format) */
  minDuration: templated(nonNegativeInteger(), null),
  /** Maximum track duration in seconds (CLI accepts MM:SS format) */
  maxDuration: templated(positiveInteger(), null),
  /** Minimum bitrate in kbps */
  minBitrate: templated(positiveInteger(), null),
  /** Required codec (case-insensitive match, e.g., "FLAC", "MP3") */
  codec: templated(text(), null),
  /** Minimum play count from POPM counter (MP3 only) */
  minPlays: templated(nonNegativeInteger(), null),
  /** Safety margin for disk space checks as percentage (0-50). Default: 5 */
  diskSpaceMargin: templated(numberBetween(0, 50), 5),
  /** Abort operation if insufficient disk space. Default: false (warn only) */
  requireDiskSpace: templated(boolean(), false),
  /**
   * Verify file integrity after copy using SHA-256 checksum.
   * If verification fails, the copy is considered failed.
   */
  verify: boolean().optional(),
});
