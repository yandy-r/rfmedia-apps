/**
 * Fuzzy string matching utilities for rfmedia CLI.
 *
 * Provides string normalization and similarity comparison for suggesting
 * close matches (e.g. "did you mean" hints for unknown names).
 */

import { distance as levenshteinDistance } from "fastest-levenshtein";

/**
 * Unicode replacements for normalization.
 * Maps special Unicode characters to their ASCII equivalents.
 */
const UNICODE_REPLACEMENTS: [RegExp, string][] = [
  // Ellipsis character to three periods
  [/\u2026/g, "..."],
  // Various dash characters to hyphen
  [/[\u2013\u2014\u2015]/g, "-"],
  // Curly quotes to straight quotes
  [/[\u2018\u2019]/g, "'"],
  [/[\u201C\u201D]/g, '"'],
  // Non-breaking space to regular space
  [/\u00A0/g, " "],
];

/**
 * Characters to remove during normalization (punctuation).
 * These are stripped after other normalizations.
 */
const STRIP_PATTERN = /[.,!?;:'"()\[\]{}&@#$%^*+=<>|\\\/~`]/g;

/**
 * Normalizes a string for fuzzy matching.
 * - Converts to lowercase
 * - Replaces Unicode characters with ASCII equivalents
 * - Removes punctuation
 * - Collapses multiple spaces to single space
 * - Trims whitespace
 *
 * @param str - The string to normalize
 * @returns Normalized string for comparison
 *
 * @example
 * normalizeForMatch("Born To Make You Happy")
 * // Returns: "born to make you happy"
 *
 * normalizeForMatch("...Baby One More Time")
 * // Returns: "baby one more time"
 *
 * normalizeForMatch("…Baby One More Time")  // Unicode ellipsis
 * // Returns: "baby one more time"
 */
export function normalizeForMatch(str: string): string {
  let normalized = str.toLowerCase();

  for (const [pattern, replacement] of UNICODE_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  // Remove punctuation (including the ASCII dots we just added)
  normalized = normalized.replace(STRIP_PATTERN, "");

  // Collapse multiple spaces and trim
  normalized = normalized.replace(/\s+/g, " ").trim();

  return normalized;
}

/**
 * Calculates the similarity score between two strings.
 * Uses Levenshtein distance normalized to a 0-1 scale.
 *
 * @param str1 - First string
 * @param str2 - Second string
 * @returns Similarity score from 0 (no match) to 1 (exact match)
 */
export function compareSimilarity(str1: string, str2: string): number {
  const norm1 = normalizeForMatch(str1);
  const norm2 = normalizeForMatch(str2);

  if (norm1.length === 0 && norm2.length === 0) {
    return 1;
  }
  if (norm1.length === 0 || norm2.length === 0) {
    return 0;
  }

  const dist = levenshteinDistance(norm1, norm2);

  // Normalize to 0-1 scale (1 = perfect match)
  const maxLen = Math.max(norm1.length, norm2.length);
  const similarity = 1 - dist / maxLen;

  return similarity;
}

/**
 * Finds the closest string match from candidates.
 *
 * @param query - Input value to match
 * @param candidates - Candidate values to compare
 * @param minScore - Minimum similarity threshold (0-1, default: 0.4)
 * @returns Closest candidate above threshold, or undefined when no match qualifies
 */
export function findClosestMatch(
  query: string,
  candidates: string[],
  minScore = 0.4,
): string | undefined {
  if (candidates.length === 0) {
    return undefined;
  }

  let bestCandidate: string | undefined;
  let bestScore = -1;

  for (const candidate of candidates) {
    const score = compareSimilarity(query, candidate);
    if (score >= minScore && score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  return bestCandidate;
}
