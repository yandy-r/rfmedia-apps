/**
 * Argument parsing shared by the copy, verify and sync commands.
 *
 * Per-command differences kept on purpose:
 * - verify has its own numeric option parsers, which throw a plain `Error` with other messages.
 * - sync takes no path ranges and has no `--workers` option; its worker count comes from config only.
 */

import os from "node:os";
import type { PathEntry } from "../types/index.js";
import { InvalidNumericArgumentError } from "./errors.js";
import { logDebug } from "./logger.js";
import { getDefaultWorkers, validateWorkers } from "./parallel.js";
import { isValidRange, tryParseRange } from "./range.js";

/**
 * Upper bound shown in `--workers` help text (CPU count).
 *
 * Display only: `validateWorkers` applies its own, separate limit.
 */
export const MAX_WORKERS_HINT = os.cpus().length;

/**
 * Parses a path string that may include an optional range suffix.
 *
 * Format: "path,START-END" (e.g., "/music/Artist/Album,001-005")
 * Uses the same comma delimiter logic as file-based input.
 *
 * @param pathString - Path string from CLI argument
 * @returns PathEntry with path and optional range
 */
export function parsePathWithRange(pathString: string): PathEntry {
  const lastCommaIdx = pathString.lastIndexOf(",");

  if (lastCommaIdx === -1) {
    return { path: pathString };
  }

  const potentialRange = pathString.substring(lastCommaIdx + 1);

  if (isValidRange(potentialRange)) {
    const range = tryParseRange(potentialRange);
    const pathPart = pathString.substring(0, lastCommaIdx);

    if (range) {
      logDebug(`Parsed CLI path range: ${pathPart} with range ${potentialRange}`);
      return { path: pathPart, range };
    }
  }

  return { path: pathString };
}

/**
 * Checks if a path string has a range suffix.
 *
 * @param pathString - Path string to check
 * @returns True if the path has a valid range suffix
 */
export function hasRangeSuffix(pathString: string): boolean {
  const lastCommaIdx = pathString.lastIndexOf(",");

  if (lastCommaIdx === -1) {
    return false;
  }

  const potentialRange = pathString.substring(lastCommaIdx + 1);
  return isValidRange(potentialRange);
}

/**
 * Resolves the worker count: CLI value, then config value, then the CPU-based default, clamped by
 * `validateWorkers`.
 *
 * @param cliWorkers - Value of `--workers`, or undefined when absent or not supported
 * @param configWorkers - `copy.workers` from the config file
 * @returns Validated worker count
 */
export function resolveWorkerCount(cliWorkers?: number, configWorkers?: number): number {
  return validateWorkers(cliWorkers ?? configWorkers ?? getDefaultWorkers());
}

/**
 * Parses a string to an integer.
 *
 * @param value - Raw option value from the CLI
 * @param optionName - Option name used in the error message
 * @returns Parsed integer
 * @throws InvalidNumericArgumentError if the value is not a number
 */
function parseIntArg(value: string, optionName: string): number {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new InvalidNumericArgumentError(optionName, value, "expected an integer");
  }
  return parsed;
}

/**
 * Creates a Commander argParser that parses an integer and names the option in its error.
 *
 * @param optionName - Option name used in the error message
 * @returns Parser suitable for `Option.argParser()`
 */
export function createIntArgParser(optionName: string): (value: string) => number {
  return (value: string) => parseIntArg(value, optionName);
}

/**
 * Parses a string to a float for rating values.
 * Supports both integer (4) and float (3.5) formats.
 *
 * @param value - Raw option value from the CLI
 * @param optionName - Option name used in the error message
 * @returns Parsed value between 1.0 and 5.0
 * @throws InvalidNumericArgumentError if the value is not a number or is out of range
 */
export function parseFloatArg(value: string, optionName: string = "value"): number {
  const parsed = parseFloat(value);
  if (Number.isNaN(parsed)) {
    throw new InvalidNumericArgumentError(optionName, value, "expected a numeric value");
  }
  if (parsed < 1.0 || parsed > 5.0) {
    throw new InvalidNumericArgumentError(optionName, parsed, "out of range", 1.0, 5.0);
  }
  return parsed;
}
