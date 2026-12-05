/**
 * Tracking-layer benchmarks: SQLite throughput and latency.
 *
 * Measures SQLite completed-source tracking at each scale:
 * - write throughput: recordCompleted() for N sources per iteration
 * - read latency: loadTrackingState() over a pre-populated state of N entries
 *
 * Database mode routes through better-sqlite3 (operations + completed_sources
 * tables).
 *
 * Fixtures are built with top-level await because vitest benchmark mode
 * does not run beforeAll/afterAll hooks; cleanup happens on process exit.
 *
 * Run with: npm run bench --workspace packages/rfmedia-cli
 */

import path from "node:path";

import { bench, describe } from "vitest";

import { loadTrackingState, recordCompleted } from "../src/lib/completed-tracker.js";
import { createOperation, initializeDatabase } from "../src/lib/db.js";
import type { DbConnection } from "../src/types/db.js";
import type { TrackingConfig } from "../src/types/tracking.js";
import {
  benchOptionsFor,
  benchScales,
  createBenchRoot,
  registerBenchCleanup,
  silenceCliOutput,
} from "./helpers.js";

silenceCliOutput();

let operationCounter = 0;

/** Builds a database-backed tracking config with its own operation. */
function dbConfig(db: DbConnection, scale: number): TrackingConfig {
  const operationId = createOperation(db, {
    command: "copy-album",
    mode: "album",
    inputFile: null,
    optionsHash: `bench-${scale}-${operationCounter++}`,
    ratingKey: null,
    rangeKey: "001-001",
    convertKey: null,
    totalSources: scale,
  });

  return {
    db,
    operationId,
  };
}

/**
 * Write benchmarks intentionally append to the same fixture across
 * iterations. SQLite b-tree insert cost grows logarithmically over the few
 * thousand rows accumulated in a run. Resetting the fixture inside the
 * measured function would dominate the cost being measured.
 */
let writeCounter = 0;

for (const scale of benchScales()) {
  const root = await createBenchRoot("rfmedia-bench-tracking-");
  const db = await initializeDatabase(path.join(root, "tracking.db"));
  registerBenchCleanup(() => db.close());

  const dbWrite = dbConfig(db, scale);
  const dbRead = dbConfig(db, scale);

  // Pre-populate the read fixtures with exactly `scale` entries
  for (let index = 0; index < scale; index++) {
    const sourcePath = `/bench/library/artist-${index}`;
    recordCompleted(dbRead, sourcePath);
  }

  describe(`tracking ${scale} entries`, () => {
    bench(
      `database: record ${scale} completions`,
      () => {
        for (let index = 0; index < scale; index++) {
          recordCompleted(dbWrite, `/bench/library/db-write-${writeCounter++}`);
        }
      },
      benchOptionsFor(scale),
    );

    bench(
      "database: load tracking state",
      () => {
        loadTrackingState(dbRead);
      },
      benchOptionsFor(scale),
    );
  });
}
