/**
 * Clean operation benchmarks (issue #57).
 *
 * Measures the scan phase that dominates `rfmedia clean` runtime:
 * findEmptyAlbums() directory traversal (default and unlimited depth) and
 * the findEmptyArtists() cascade analysis. The scan functions are
 * benchmarked directly because executeClean() interleaves unconditional
 * terminal output with the work being measured; deletion itself is a
 * non-idempotent rm of the found set.
 *
 * Fixtures are built once per scale with top-level await; cleanup happens
 * on process exit. Each benchmark runs in its own test via benchCase().
 *
 * Run with: npm run bench --workspace packages/rfmedia-cli
 */

import { describe } from "vitest";

import { findEmptyAlbums, findEmptyArtists } from "../src/actions/clean.js";
import {
  benchCase,
  benchScales,
  buildCleanLibrary,
  createBenchRoot,
  silenceCliOutput,
} from "./helpers.js";

silenceCliOutput();

for (const scale of benchScales()) {
  const root = await createBenchRoot("rfmedia-bench-clean-");
  const library = await buildCleanLibrary(root, scale);
  // Pre-compute the empty set once for the cascade benchmark
  const emptyAlbums = await findEmptyAlbums(library);

  describe(`clean scan ${scale} files`, () => {
    benchCase(
      "findEmptyAlbums (default depth)",
      async () => {
        await findEmptyAlbums(library);
      },
      scale,
    );

    benchCase(
      "findEmptyAlbums (unlimited depth)",
      async () => {
        await findEmptyAlbums(library, { depth: 0 });
      },
      scale,
    );

    benchCase(
      "findEmptyArtists (cascade analysis)",
      async () => {
        await findEmptyArtists(library, emptyAlbums);
      },
      scale,
    );
  });
}
