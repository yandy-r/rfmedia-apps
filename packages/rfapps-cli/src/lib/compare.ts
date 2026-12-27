/** Locale-independent string comparator, for output that must sort the same on every host. */
export function compareCodePoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
