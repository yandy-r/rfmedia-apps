/** Schemas for the `discovery` provider section and the Lidarr `policy` engine. */

import * as z from "zod";
import type {
  PolicyDecisionEvidenceFingerprint,
  PolicyDecisionKey,
} from "../../types/lidarr-policy.js";
import { describeType } from "../config-validation.js";
import {
  boolean,
  expected,
  integerBetween,
  namedEntries,
  report,
  starRating,
  strictBlock,
  TERMINAL_UNSAFE_TEXT,
  text,
} from "./primitives.js";

// ── discovery ──

const CREDENTIAL_MAX_BYTES = 1_024;
const UNSAFE_CREDENTIAL_TEXT = /[\u0000-\u001f\u007f-\u009f]|\p{Bidi_Control}/u;

/** A bounded credential. The message never repeats the value. */
const credential = () =>
  z
    .string({
      error: expected(
        (path) =>
          `Expected non-empty control-free string up to ${CREDENTIAL_MAX_BYTES} bytes for ${path}`,
      ),
    })
    .refine(
      (value) =>
        value.trim() !== "" &&
        Buffer.byteLength(value, "utf8") <= CREDENTIAL_MAX_BYTES &&
        !UNSAFE_CREDENTIAL_TEXT.test(value),
    );

/** Configuration for the fixed Last.fm discovery boundary. */
export const lastFmSchema = strictBlock({
  /** Last.fm application API key. SENSITIVE — never commit. */
  apiKey: credential().optional(),
  /** Provider request timeout in milliseconds. */
  timeoutMs: integerBetween(1, 300_000).optional(),
});

/** Independent discovery configuration. */
export const discoverySchema = strictBlock({
  /** Last.fm similar-artist discovery configuration. */
  lastfm: lastFmSchema.optional(),
});

// ── policy.rules ──

/**
 * An existing Lidarr quality profile, by name or numeric id. An id is kept as a
 * string because the resolver tries an id-shaped string before matching names.
 */
const qualityProfileReference = z
  .custom<string | number>(
    (value) =>
      typeof value === "number"
        ? Number.isSafeInteger(value) && value >= 1
        : typeof value === "string" && value.trim() !== "",
    {
      error: expected(
        (path, input) =>
          `Expected a quality profile name or a positive integer profile id for ${path}, got ${
            typeof input === "number" ? input : describeType(input)
          }`,
      ),
    },
  )
  .transform(String);

const playCount = () => integerBetween(0, 1_000_000);
const proposalCap = () => integerBetween(1, 100);

/** Configuration for the fixed `rating-quality-upgrade` policy rule. */
export const ratingQualityUpgradeSchema = strictBlock({
  /** Whether the rule participates in an evaluation. */
  enabled: boolean().optional(),
  /** Plex artist rating floor on the 1-5 star input scale. */
  minRating: starRating().optional(),
  /** Existing Lidarr quality profile, by name or numeric id. */
  targetQualityProfile: qualityProfileReference.optional(),
  /** Per-rule proposal cap. */
  maxProposals: proposalCap().optional(),
});

/** Configuration for the fixed `stale-monitoring-cleanup` policy rule. */
export const staleMonitoringSchema = strictBlock({
  enabled: boolean().optional(),
  /** Inclusive total-play ceiling. Absolute count, NOT recency. */
  maxPlays: playCount().optional(),
  /** Minimum whole days since the latest trustworthy Plex track view. */
  minDaysSinceLastViewed: integerBetween(1, 36_500).optional(),
  /** Star rating at or above which an artist is never unmonitored. */
  protectRatingAtOrAbove: starRating().optional(),
  /** Require at least one Plex track to have joined this artist. */
  requireTrackCoverage: boolean().optional(),
  /** Minimum Lidarr `statistics.trackFileCount` to consider the artist acquired. */
  minTrackFileCount: integerBetween(0, 1_000_000).optional(),
  maxProposals: proposalCap().optional(),
});

/** Configuration for the fixed `discovery-seed` policy rule. */
export const discoverySeedSchema = strictBlock({
  enabled: boolean().optional(),
  minRating: starRating().optional(),
  minPlays: playCount().optional(),
  maxSeeds: integerBetween(1, 100).optional(),
});

/** The three fixed policy rules. Unknown rule ids are rejected. */
export const policyRulesSchema = strictBlock({
  "rating-quality-upgrade": ratingQualityUpgradeSchema.optional(),
  "stale-monitoring-cleanup": staleMonitoringSchema.optional(),
  "discovery-seed": discoverySeedSchema.optional(),
});

// ── policy.overrides ──

const MAX_OVERRIDES = 500;
const DECISION_KEY_MAX_LENGTH = 256;
const REASON_MAX_BYTES = 512;
const FINGERPRINT = /^sha256:[0-9a-f]{64}$/u;

/** A stable three-segment proposal key, e.g. `stale-monitoring-cleanup:artist:233`. */
function isProposalKey(key: string): boolean {
  if (key.length > DECISION_KEY_MAX_LENGTH || TERMINAL_UNSAFE_TEXT.test(key)) return false;
  const match =
    /^(?:discovery-seed:plex:[^:]+|(?:rating-quality-upgrade|stale-monitoring-cleanup):artist:([1-9][0-9]*))$/u.exec(
      key,
    );
  return match !== null && (match[1] === undefined || Number.isSafeInteger(Number(match[1])));
}

/**
 * Requires a plain object whose keys are all its own visible data properties.
 * Returns whether it is safe to read; getters are reported, never called.
 */
function checkPlainData(
  value: unknown,
  path: PropertyKey[],
  ctx: z.core.$RefinementCtx,
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    report(ctx, path, (at) => `Expected plain object for ${at}, got ${describeType(value)}`);
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    report(ctx, path, (at) => `Unsafe object prototype at ${at}`);
    return false;
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) {
      report(
        ctx,
        typeof key === "string" ? [...path, key] : path,
        (at) => `Expected own enumerable data property ${at}`,
      );
      return false;
    }
  }
  return true;
}

/** Checks the raw mapping before any entry is read. */
function checkOverrides(value: unknown, ctx: z.core.$RefinementCtx): void {
  if (!checkPlainData(value, [], ctx)) return;
  const keys = Object.keys(value);
  if (keys.length > MAX_OVERRIDES) {
    return report(ctx, [], (path) => `Expected at most ${MAX_OVERRIDES} entries for ${path}`);
  }
  for (const key of keys) {
    if (!isProposalKey(key)) {
      return report(ctx, [key], (path) => `Invalid proposal decision key ${path}`);
    }
    if (!checkPlainData(value[key], [key], ctx)) return;
  }
}

/** One durable, evidence-bound operator decision override. */
export const policyOverrideSchema = strictBlock({
  action: z.literal("suppress", {
    error: expected((path, input) => `Expected "suppress" for ${path}, got ${describeType(input)}`),
  }),
  evidenceFingerprint: z.custom<PolicyDecisionEvidenceFingerprint>(
    (value) => typeof value === "string" && FINGERPRINT.test(value),
    {
      error: expected(
        (path, input) =>
          `Expected lowercase sha256 fingerprint for ${path}, got ${describeType(input)}`,
      ),
    },
  ),
  reason: z
    .string({
      error: expected(
        (path) =>
          `Expected an already-trimmed terminal-safe string up to ${REASON_MAX_BYTES} bytes for ${path}`,
      ),
    })
    .refine(
      (value) =>
        value !== "" &&
        value.trim() === value &&
        Buffer.byteLength(value, "utf8") <= REASON_MAX_BYTES &&
        !TERMINAL_UNSAFE_TEXT.test(value),
    ),
});

const policyOverridesSchema = z
  .unknown()
  .superRefine(checkOverrides)
  .pipe(namedEntries(policyOverrideSchema))
  .transform(
    (overrides): Readonly<Record<PolicyDecisionKey, z.output<typeof policyOverrideSchema>>> =>
      Object.freeze(Object.assign(Object.create(null) as typeof overrides, overrides)),
  );

/** Consumption-driven Lidarr policy engine options. Defaults are applied by `resolvePolicyConfig`. */
export const policySchema = strictBlock({
  /** Plex music library consumption signals are read from. */
  plexLibrary: text().optional(),
  rules: policyRulesSchema.optional(),
  /** Durable suppressions keyed by a stable three-segment proposal key. */
  overrides: policyOverridesSchema.optional(),
});
