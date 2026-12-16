/**
 * Schemas for named filters: `filters` (local audio metadata) and `plexFilters`
 * (media-server queries). Both are trees of rules and groups with a depth limit.
 */

import * as z from "zod";
import { MEDIA_FILTER_MAX_DEPTH } from "../../types/media-filters.js";
import {
  block,
  expected,
  integerBetween,
  list,
  namedEntries,
  nonNegativeInteger,
  number,
  objectThen,
  oneOf,
  positiveInteger,
  report,
  starRating,
  strictBlock,
  tagged,
  text,
} from "./primitives.js";

/**
 * Match strategy for filter groups.
 * - all: AND logic - all rules must match (short-circuits on first false)
 * - any: OR logic - at least one rule must match (short-circuits on first true)
 */
export const filterMatchSchema = oneOf("match type", ["all", "any"]);

const nonEmptyRules = <T extends z.ZodType>(rule: T) =>
  list(rule).min(1, { error: expected((path) => `Rules array cannot be empty at ${path}`) });

/** Types rules as one shape over all fields, so code can build a rule from a field chosen at run time. */
const anyField = <T>(schema: z.ZodType<T>): z.ZodType<Pick<T, keyof T>> => schema;

/** A nested group of rules. `Rule` is the leaf rule type. */
export interface RuleGroup<Rule> {
  /** Discriminator for group containers */
  type: "group";
  /** Boolean logic: 'all' for AND, 'any' for OR */
  match: z.output<typeof filterMatchSchema>;
  /** Array of rules or nested groups */
  rules: (Rule | RuleGroup<Rule>)[];
}

/**
 * Builds the schema for one rule tree. Levels are built up to the depth limit
 * instead of recursively, so hostile nesting ends in an error, not a stack overflow.
 */
function ruleTree<Rule extends z.ZodType>(
  rule: Rule,
  label: string,
): z.ZodType<z.output<Rule> | RuleGroup<z.output<Rule>>> {
  type Node = z.ZodType<z.output<Rule> | RuleGroup<z.output<Rule>>>;

  let node: Node = z.custom<z.output<Node>>(() => false, {
    error: expected(
      (path) => `${label} nesting depth exceeds maximum of ${MEDIA_FILTER_MAX_DEPTH} at ${path}`,
    ),
  });
  for (let level = 0; level < MEDIA_FILTER_MAX_DEPTH; level += 1) {
    const group = block({
      type: z.literal("group"),
      match: filterMatchSchema,
      rules: nonEmptyRules(node),
    });
    node = objectThen(tagged("type", "rule type", [rule, group])) as Node;
  }
  return node;
}

// ── filters ──

const LOCAL_OPERATORS = [">=", "<=", "==", "contains", "within"] as const;

/** A rule for the given fields, which all accept the same kind of value. */
const localRule = <const F extends readonly [string, ...string[]], V extends z.ZodType>(
  fields: F,
  value: V,
) =>
  block({
    type: z.literal("rule"),
    field: z.enum(fields),
    /**
     * - >=, <=: numeric fields
     * - ==: exact equality (all fields)
     * - contains: Substring match for strings, array.includes() for array fields
     * - within: Time-based range (e.g., "30d" for date_added field)
     */
    operator: oneOf("filter operator", LOCAL_OPERATORS),
    value,
  });

/**
 * A leaf condition on audio metadata, dispatched on `field`:
 * - rating: star rating (1.0-5.0), normalized before comparing
 * - genre, artist: array fields from music-metadata
 * - year, bpm: numbers from metadata
 * - date_added: human-readable input like "30d"
 */
export const filterRuleSchema = anyField(
  tagged("field", "filter field", [
    localRule(["rating"], starRating()),
    localRule(["year", "bpm"], number()),
    localRule(["genre", "artist", "date_added"], text()),
  ]),
);

/** Intervening tracks required before an artist or genre may repeat. */
const separationGap = () => integerBetween(1, 100);

/** Optional post-filter sequencing policy for local smart playlists. */
export const separationSchema = strictBlock({
  /** Minimum number of intervening tracks before an artist may repeat */
  artist: separationGap().optional(),
  /** Minimum number of intervening tracks before a genre may repeat */
  genre: separationGap().optional(),
  /** Prefer alternating library-relative BPM bands */
  tempo: oneOf("tempo separation", ["alternate"]).optional(),
  /** Prefer balanced release-decade representation */
  era: oneOf("era separation", ["distribute"]).optional(),
  /** Prefer a BPM-derived low/medium/high energy arc */
  energy: oneOf("energy separation", ["alternate", "rise", "fall", "wave"]).optional(),
});

/** Top-level smart filter definition. */
export const smartFilterSchema = block({
  /** Root-level boolean logic: 'all' for AND, 'any' for OR */
  match: filterMatchSchema,
  /** Array of rules or groups at the top level */
  rules: nonEmptyRules(ruleTree(filterRuleSchema, "Filter")),
  /** Optional post-filter ordering policy for local playlists */
  separation: separationSchema.optional(),
});

export const filtersSchema = namedEntries(smartFilterSchema);

// ── plexFilters ──

const mediaRule = <
  const F extends readonly [string, ...string[]],
  O extends z.ZodType,
  V extends z.ZodType,
>(
  fields: F,
  operator: O,
  value: V,
) => block({ type: z.literal("rule"), field: z.enum(fields), operator, value });

const numericOperator = oneOf("operator of a numeric field", [">=", "<=", "==", "!="]);
const textOperator = oneOf("operator of a text field", ["contains", "not_contains", "==", "!="]);

/**
 * A leaf condition on media-server data, dispatched on `field`. Availability
 * varies by media type:
 * - artistRating: Works on all types (artist, album, track)
 * - albumRating: Works on albums and tracks only
 * - trackRating: Works on tracks only
 * - style: Works on artists and albums only
 *
 * Rating values use the public 1-5 star input scale; evaluators normalize them
 * before comparing generic entity ratings.
 */
export const mediaFilterRuleSchema = anyField(
  tagged("field", "Plex filter field", [
    mediaRule(["artistRating", "albumRating", "trackRating"], numericOperator, starRating()),
    mediaRule(["year", "minYear", "maxYear"], numericOperator, integerBetween(1000, 9999)),
    mediaRule(["minPlays"], numericOperator, nonNegativeInteger()),
    mediaRule(["album", "artist", "genre", "mood", "style", "title"], textOperator, text()),
  ]),
);

/** A complete named media filter with optional query defaults. */
export const mediaFilterSchema = block({
  match: filterMatchSchema,
  rules: nonEmptyRules(ruleTree(mediaFilterRuleSchema, "Plex filter")),
  library: text().optional(),
  type: oneOf("Plex media type", ["track", "album", "artist"]).optional(),
  limit: positiveInteger().optional(),
});

export const mediaFiltersSchema = namedEntries(mediaFilterSchema).superRefine((filters, ctx) => {
  if (Object.keys(filters).some((name) => name.trim() === "")) {
    report(ctx, [], () => "Invalid filter name: filter names cannot be empty");
  }
});
