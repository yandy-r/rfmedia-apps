/**
 * Interactive environment detection and stdin helpers for rfmedia CLI tools.
 *
 * Provides the TTY checks that gate interactive features, and the stdin
 * cleanup that must run after an Ink component exits.
 *
 * @module @rfmedia/common/interactive
 */

import { isJsonMode, logDebug } from "./logger.js";

/**
 * Delay in milliseconds to let buffered stdin drain after Ink exits.
 *
 * After Ink exits raw mode, any buffered input (like the Enter keypress that
 * confirmed a selection) needs time to be discarded before subsequent readline
 * prompts can safely use stdin.
 */
export const STDIN_CLEANUP_DELAY_MS = 100;

/**
 * Checks if the current environment supports interactive mode.
 *
 * Returns true when stdin is a TTY and JSON mode is not enabled.
 * This is the base check for any interactive features that require
 * user input and should not run in CI/CD or piped environments.
 *
 * @returns true if interactive prompts are supported
 */
export function isInteractiveEnvironment(): boolean {
  return process.stdin.isTTY === true && !isJsonMode();
}

/**
 * Guards an interactive flow: throws when stdin is not a TTY or JSON
 * output mode is enabled.
 *
 * @throws Error naming the reason interactive mode is unavailable
 */
export function requireInteractiveMode(): void {
  if (process.stdin.isTTY !== true) {
    throw new Error(
      "Interactive mode requires a TTY terminal. Cannot use --interactive in piped input, CI, or non-interactive environments.",
    );
  }
  if (isJsonMode()) {
    throw new Error(
      "Interactive mode cannot be used with --json output. Remove --json or --interactive.",
    );
  }
}

/**
 * Reads and discards whatever stdin delivers for `delayMs`, then pauses stdin.
 *
 * Callers set the raw mode they need before calling. Does nothing useful
 * unless stdin is a TTY.
 */
export async function discardBufferedStdin(delayMs: number): Promise<void> {
  const discardHandler = (): void => {
    // Intentionally discard any data
  };
  process.stdin.on("data", discardHandler);
  process.stdin.resume();
  try {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  } finally {
    process.stdin.removeListener("data", discardHandler);
    process.stdin.pause();
  }
}

/**
 * Restores stdin after an Ink component exits.
 *
 * Ink leaves stdin in raw mode, and the Enter keypress that confirmed the
 * selection stays buffered. This exits raw mode and drains that input so a
 * following readline prompt does not close early. A failure is logged at
 * debug level and otherwise ignored: the selection result is still valid.
 *
 * @param delayMs - How long to drain buffered input
 */
export async function restoreStdinAfterInk(
  delayMs: number = STDIN_CLEANUP_DELAY_MS,
): Promise<void> {
  if (!process.stdin.isTTY) return;
  try {
    process.stdin.setRawMode(false);
    await discardBufferedStdin(delayMs);
  } catch (stdinError) {
    logDebug(
      `Stdin cleanup warning: ${stdinError instanceof Error ? stdinError.message : String(stdinError)}`,
    );
  }
}
