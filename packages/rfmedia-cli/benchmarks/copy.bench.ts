/**
 * Copy operation benchmarks (issue #57).
 *
 * Measures executeAlbumCopy() throughput at each scale for both regular
 * copies and hardlinks. One iteration = one full album-mode copy of the
 * fixture library (scale files), so files/sec = hz x scale.
 *
 * Fixtures are built once per scale with top-level await; cleanup happens
 * on process exit. Each benchmark runs in its own test via benchCase().
 *
 * Run with: npm run bench --workspace packages/rfmedia-cli
 */

import path from "node:path";

import { describe } from "vitest";

import { executeAlbumCopy } from "../src/actions/copy-album.js";
import { closeDatabase, createOperation, initializeDatabase } from "../src/lib/db.js";
import type { CopyOptions } from "../src/types/options.js";
import type { TrackingConfig } from "../src/types/tracking.js";
import {
  benchCase,
  benchScales,
  buildArtistLibrary,
  createBenchRoot,
  makeCopyOptions,
  silenceCliOutput,
} from "./helpers.js";

silenceCliOutput();

type BenchmarkCopyOptions = CopyOptions & { benchmarkDisableContentHashing?: boolean };

for (const scale of benchScales()) {
  const root = await createBenchRoot("rfmedia-bench-copy-");
  const source = await buildArtistLibrary(root, "Bench Artist", scale);
  const copyDest = path.join(root, "dest-copy");
  const trackedBaselineDest = path.join(root, "dest-copy-tracked-baseline");
  const trackedCopyDest = path.join(root, "dest-copy-tracked");
  const hardlinkDest = path.join(root, "dest-hardlink");
  const trackingDb = await initializeDatabase(path.join(root, "tracking.db"));

  const createTrackingBaselineConfig = (): TrackingConfig => ({
    db: trackingDb,
    operationId: createOperation(trackingDb, {
      command: "copy-album",
      mode: "album",
      inputFile: null,
      optionsHash: "bench-sqlite-inventory-baseline",
      ratingKey: null,
      rangeKey: "001-001",
      convertKey: null,
    }),
  });
  const createTrackingConfig = (): TrackingConfig => ({
    db: trackingDb,
    operationId: createOperation(trackingDb, {
      command: "copy-album",
      mode: "album",
      inputFile: null,
      optionsHash: "bench-content-hash",
      ratingKey: null,
      rangeKey: "001-001",
      convertKey: null,
    }),
  });

  process.once("exit", () => closeDatabase(trackingDb));

  describe(`copy ${scale} files`, () => {
    benchCase(
      "copy (force overwrite)",
      async () => {
        await executeAlbumCopy(source, copyDest, makeCopyOptions());
      },
      scale,
    );

    benchCase(
      "copy with SQLite inventory baseline (hash disabled)",
      async () => {
        const options = makeCopyOptions({
          trackCompleted: true,
        }) as BenchmarkCopyOptions;
        options.benchmarkDisableContentHashing = true;
        await executeAlbumCopy(
          source,
          trackedBaselineDest,
          options,
          undefined,
          createTrackingBaselineConfig(),
        );
      },
      scale,
    );

    benchCase(
      "copy with content hashing + SQLite inventory",
      async () => {
        await executeAlbumCopy(
          source,
          trackedCopyDest,
          makeCopyOptions({ trackCompleted: true }),
          undefined,
          createTrackingConfig(),
        );
      },
      scale,
    );

    benchCase(
      "hardlink (force overwrite)",
      async () => {
        await executeAlbumCopy(source, hardlinkDest, makeCopyOptions({ hardlink: true }));
      },
      scale,
    );

    benchCase(
      "dry-run preview",
      async () => {
        await executeAlbumCopy(source, copyDest, makeCopyOptions({ dryRun: true }));
      },
      scale,
    );
  });
}
