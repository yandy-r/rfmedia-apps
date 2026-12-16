import {
  block,
  httpUrl,
  integerBetween,
  nonNegativeInteger,
  positiveInteger,
  strictBlock,
  text,
} from "./primitives.js";
import { profilePresetsSchema } from "./lidarr-presets.js";

/**
 * Resilience tuning knobs for the Lidarr integration.
 * All keys are optional and config-only (no CLI flags); defaults are applied
 * at the consumption site with `??` — never written back into config.
 */
export const lidarrResilienceSchema = block({
  /** Circuit-breaker failure threshold before tripping (default: 3). */
  failureThreshold: positiveInteger().optional(),
  /** Sliding window in seconds for counting failures (default: 300). */
  failureWindowSeconds: positiveInteger().optional(),
  /** Open-circuit cooldown in seconds before a half-open probe (default: 60). */
  cooldownSeconds: positiveInteger().optional(),
  /** In-place retry attempts for read operations; 0 disables (default: 1). */
  retryAttempts: nonNegativeInteger().optional(),
  /** Cap in ms for retry backoff and honored Retry-After waits (default: 15_000). */
  retryBackoffCapMs: positiveInteger().optional(),
  /** Metadata cache fresh window in seconds; 0 disables caching (default: 900). */
  cacheTtlSeconds: nonNegativeInteger().optional(),
  /** Maximum stale age in seconds served under --allow-stale (default: 86_400). */
  cacheStaleMaxAgeSeconds: positiveInteger().optional(),
  /** Maximum replay attempts for deferred intents (default: 5). */
  deferredMaxAttempts: positiveInteger().optional(),
});

/** Optional overrides for one Lidarr scheduler execution lane. */
export const lidarrSchedulerLaneSchema = block({
  /** Maximum operations from this lane that may execute concurrently. */
  concurrency: integerBetween(1, 32).optional(),
  /** Maximum operations admitted from this lane in one scheduler batch. */
  operationBudget: integerBetween(1, 10_000).optional(),
  /** Additional attempts for retryable, idempotent operations. */
  retryAttempts: integerBetween(0, 10).optional(),
  /** Maximum scheduler retry delay in milliseconds. */
  retryBackoffCapMs: integerBetween(1, 300_000).optional(),
});

/** Scheduler isolation, budget, and retry overrides for Lidarr execution lanes. */
export const lidarrSchedulerSchema = block({
  /** Per-lane overrides; omitted fields retain safe built-in defaults. */
  lanes: block({
    /** Reliable operations backed only by Lidarr's local database. */
    "local-only": lidarrSchedulerLaneSchema.optional(),
    /** Operations that require Lidarr's upstream metadata provider. */
    "metadata-dependent": lidarrSchedulerLaneSchema.optional(),
    /** Operations backed by independent discovery providers. */
    discovery: lidarrSchedulerLaneSchema.optional(),
    /** File-mutating or bulk destructive operations. */
    destructive: lidarrSchedulerLaneSchema.optional(),
  }).optional(),
});

const cascadeCount = () => integerBetween(1, 1_000_000).optional();

/** Static per-plan allowances and modelling assumptions for Lidarr cascade analysis. */
export const lidarrCascadeAnalysisSchema = strictBlock({
  budgets: strictBlock({
    indexerQueries: cascadeCount(),
    acquisitionCandidates: cascadeCount(),
  }).optional(),
  assumptions: strictBlock({
    albumsPerArtist: cascadeCount(),
    indexerQueriesPerCandidate: cascadeCount(),
  }).optional(),
});

/** Connection settings and tuning for the `rfmedia lidarr` command namespace. */
export const lidarrSchema = block({
  /** Lidarr base URL (e.g., "http://localhost:8686"). */
  baseUrl: httpUrl().optional(),
  /** Lidarr API key (X-Api-Key header). SENSITIVE — never commit. */
  apiKey: text().optional(),
  /** Request timeout in ms; client default 30_000. */
  timeoutMs: positiveInteger().optional(),
  /** Resilience tuning knobs (circuit breaker, retries, cache, deferred queue). */
  resilience: lidarrResilienceSchema.optional(),
  /** Per-lane scheduler isolation, budget, and retry overrides. */
  scheduler: lidarrSchedulerSchema.optional(),
  /** Static per-plan cascade allowances and modelling assumptions. */
  cascadeAnalysis: lidarrCascadeAnalysisSchema.optional(),
  /** Strict local quality preset packs; absent preserves legacy configuration behavior. */
  profilePresets: profilePresetsSchema.optional(),
});
