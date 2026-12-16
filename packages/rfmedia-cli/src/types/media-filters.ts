/**
 * Provider-neutral media filter definitions with nested boolean logic.
 *
 * The field and operator vocabulary intentionally preserves the existing
 * configuration DSL. Provider adapters may translate supported rules for
 * server-side pushdown; residual evaluation uses these same domain types.
 */

import type * as z from "zod";
import type {
  filterMatchSchema,
  mediaFilterRuleSchema,
  mediaFilterSchema,
  RuleGroup,
} from "../lib/config-schema/filters.js";

/** Maximum supported nesting depth for filter groups. */
export const MEDIA_FILTER_MAX_DEPTH = 20;

/** Media-domain fields available to named server filters. */
export type MediaFilterField = MediaFilterRule["field"];

/** Comparisons supported by media filter rules. */
export type MediaFilterOperator = MediaFilterRule["operator"];

/** Boolean match strategy for a filter or group. */
export type MediaFilterMatch = z.output<typeof filterMatchSchema>;

/** A leaf condition in a media filter expression. */
export type MediaFilterRule = z.output<typeof mediaFilterRuleSchema>;

/** A nested boolean group in a media filter expression. */
export type MediaFilterGroup = RuleGroup<MediaFilterRule>;

/** Recursive media filter expression node. */
export type MediaFilterNode = MediaFilterRule | MediaFilterGroup;

/** A complete named media filter with optional query defaults. */
export type MediaFilter = z.output<typeof mediaFilterSchema>;

/** Named media filter definitions. */
export type MediaFiltersConfigOptions = Record<string, MediaFilter>;

/**
 * Check whether an expression node is a leaf rule.
 *
 * @param node - Filter expression node to inspect.
 * @returns True when the node is a leaf rule.
 */
export function isMediaFilterRule(node: MediaFilterNode): node is MediaFilterRule {
  return node.type === "rule";
}

/**
 * Check whether an expression node is a nested group.
 *
 * @param node - Filter expression node to inspect.
 * @returns True when the node is a group.
 */
export function isMediaFilterGroup(node: MediaFilterNode): node is MediaFilterGroup {
  return node.type === "group";
}
