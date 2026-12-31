/**
 * Hierarchical service tagging primitives.
 *
 * Barrel for the two tag entry points consumed through `src/lib/index.ts`:
 *
 * - **tag-index**: the ancestor-closed service/tag projection and its memo
 * - **tag-suggestions**: segment-aware "did you mean" for an unmatched pattern
 *
 * Other tag submodules are imported directly at their use sites.
 *
 * @module rfapps-cli/lib/tags
 */

// The tag index: ancestor closure, staleness, and the per-config memo.
export { getTagIndex } from "./tag-index.js";

// Segment-aware suggestions for an unmatched `--tag` pattern
export { findClosestTag } from "./tag-suggestions.js";
