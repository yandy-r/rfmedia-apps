/**
 * Small dependency-free helpers shared by the CLIs.
 *
 * @module utils
 */

/**
 * Checks for a non-null, non-array object. Class instances are accepted; use
 * {@link isPlainRecord} to reject them.
 *
 * @param value - Value to check
 * @returns true if the value can be read as a string-keyed record
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks for a plain object: an object literal, parsed JSON/YAML mapping or null-prototype object.
 *
 * The prototype check matters for parsed YAML: an explicit type tag (`!!set`, `!!omap`,
 * `!!timestamp`, `!!binary`) yields a `Set`, `Map`, `Date` or `Buffer`, whose `Object.keys()` is
 * empty or index-like, so {@link isRecord} would let it pass as a silently empty mapping.
 *
 * @param value - Value to check
 * @returns true if the value is a record that is not a class instance (Date, Map, Error, ...)
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Extracts a message from a caught value. Does not redact; the result may contain whatever the
 * thrown error contained.
 *
 * @param error - Caught value
 * @returns The error's message, or the value converted to a string
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checks whether a caught value carries one of the given error codes, such as `ENOENT`.
 *
 * @param error - Caught value
 * @param codes - Codes to match
 * @returns true if the value has a `code` equal to any of `codes`
 */
export function hasErrnoCode(error: unknown, ...codes: string[]): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    codes.includes(error.code)
  );
}

/**
 * Waits for a fixed delay.
 *
 * @param milliseconds - Delay in milliseconds
 */
export function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
