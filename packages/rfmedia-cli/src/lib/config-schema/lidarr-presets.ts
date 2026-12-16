/**
 * Schema for `lidarr.profilePresets`: strict, self-contained quality preset
 * packs that are written to a live Lidarr server, so nothing unexpected may pass.
 */

import * as z from "zod";
import { describeType } from "../config-validation.js";
import {
  boolean,
  expected,
  invalidChoice,
  namedEntries,
  objectThen,
  report,
  strictBlock,
  tagged,
  TERMINAL_UNSAFE_TEXT,
} from "./primitives.js";

const MAX_PACKS = 32;
const MAX_RESOURCES = 100;
const MAX_FIELDS = 100;
const MAX_FIELD_NUMBER = 1_000_000_000;
const MAX_QUALITY_DEPTH = 10;
const MAX_QUALITY_NODES = 500;
const MAX_STRING_BYTES = 2_048;
const MAX_EXPANDED_BYTES = 1024 * 1024;
const MAX_SCORE = 10_000;

const BUILTIN_PACK_IDS = new Set(["balanced", "lossless", "space-saver"]);
const PACK_ID = /^[a-z0-9][a-z0-9-]*$/u;
const UNSAFE_KEY = /(?:__proto__|prototype|constructor|token|password|apikey|secret)/iu;

/** Lidarr endpoints a pack needs. */
export const PRESET_CAPABILITIES = [
  "custom-format-schema",
  "custom-format-create",
  "custom-format-update",
  "quality-profile-schema",
  "quality-profile-create",
  "quality-profile-update",
  "naming-read",
  "naming-examples",
  "naming-update",
] as const;

/** Custom-format specifications a pack may use. */
export const PRESET_IMPLEMENTATIONS = [
  "ReleaseTitleSpecification",
  "ReleaseGroupSpecification",
  "IndexerFlagSpecification",
  "SizeSpecification",
] as const;

/** Lidarr compares names this way, so two names that normalize alike would collide. */
function normalizedName(value: string): string {
  return value.trim().normalize("NFKC").toLocaleLowerCase("en-US");
}

// ── Raw input checks ──

/** A value waiting to be checked. Links to its parent, so a path is built only when reported. */
interface RawNode {
  readonly value: unknown;
  readonly key?: PropertyKey;
  readonly parent?: RawNode;
}

function pathOf(node: RawNode): PropertyKey[] {
  const path: PropertyKey[] = [];
  for (let at: RawNode | undefined = node; at?.key !== undefined; at = at.parent) {
    path.unshift(at.key);
  }
  return path;
}

/**
 * Checks what only the raw YAML tree can show: aliases and cycles, unsafe
 * prototypes and keys, and total size. Walks with an explicit stack because the
 * input may be nested arbitrarily deep.
 */
function checkRawTree(root: unknown, ctx: z.core.$RefinementCtx): void {
  const seen = new WeakSet<object>();
  const pending: RawNode[] = [{ value: root }];
  let bytes = 0;

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const parent = node;
    const { value } = node;
    if (typeof value === "string") {
      bytes += Buffer.byteLength(value, "utf8");
    } else if (typeof value === "object" && value !== null) {
      if (seen.has(value)) {
        return report(ctx, pathOf(node), (path) => `Aliases or cycles are not allowed at ${path}`);
      }
      seen.add(value);
      if (Array.isArray(value)) {
        bytes += value.length + 2;
        value.forEach((item, key) => pending.push({ value: item, key, parent }));
      } else {
        const prototype: unknown = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) {
          return report(ctx, pathOf(node), (path) => `Unsafe object prototype at ${path}`);
        }
        bytes += 2;
        for (const [key, child] of Object.entries(value)) {
          bytes += Buffer.byteLength(key, "utf8") + 4;
          if (UNSAFE_KEY.test(key)) {
            return report(ctx, [...pathOf(node), key], (path) => `Unsafe field name at ${path}`);
          }
          pending.push({ value: child, key, parent });
        }
      }
    }
    if (bytes > MAX_EXPANDED_BYTES) {
      return report(ctx, [], () => `Expanded preset data exceeds ${MAX_EXPANDED_BYTES} bytes`);
    }
  }
}

// ── Leaf types ──

const isSafeText = (value: string): boolean =>
  value.trim() !== "" &&
  Buffer.byteLength(value, "utf8") <= MAX_STRING_BYTES &&
  !TERMINAL_UNSAFE_TEXT.test(value);

const expectedSafeText = expected(
  (path) => `Expected non-empty terminal-safe string up to ${MAX_STRING_BYTES} bytes for ${path}`,
);

const safeText = () => z.string({ error: expectedSafeText }).refine(isSafeText);

const safeInteger = (minimum: number, maximum: number) =>
  z
    .int({
      error: expected(
        (path) => `Expected safe integer between ${minimum} and ${maximum} for ${path}`,
      ),
    })
    .min(minimum)
    .max(maximum);

const boundedList = <T extends z.ZodType>(item: T, minimum = 1, maximum = MAX_RESOURCES) =>
  z
    .array(item, {
      error: expected((path) => `Expected array with ${minimum}-${maximum} items for ${path}`),
    })
    .min(minimum)
    .max(maximum);

/** Reports every name that repeats an earlier one. */
function reportDuplicates(
  names: readonly { readonly name: string; readonly path: PropertyKey[] }[],
  ctx: z.core.$RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const { name, path } of names) {
    const normalized = normalizedName(name);
    if (seen.has(normalized)) {
      report(ctx, path, (at) => `Duplicate normalized name at ${at}`);
    }
    seen.add(normalized);
  }
}

// ── Custom formats ──

/** Rejects patterns that can backtrack catastrophically or that Lidarr cannot run. */
function regexProblem(pattern: string): string | undefined {
  if (
    /\\(?:[1-9]|k<)/u.test(pattern) ||
    /\(\?<[=!]/u.test(pattern) ||
    /\([^)]*[+*][^)]*\)(?:[+*]|\{\d)/u.test(pattern)
  ) {
    return "Unsafe regular expression";
  }
  try {
    new RegExp(pattern);
    return undefined;
  } catch {
    return "Invalid regular expression";
  }
}

const expectedFieldValue = expected((path, input) =>
  typeof input === "number"
    ? `Out-of-range number at ${path}`
    : `Expected string, number, or boolean for ${path}, got ${describeType(input)}`,
);

const fieldValue = z.custom<string | number | boolean>(
  (value) =>
    typeof value === "boolean" ||
    (typeof value === "number" && Math.abs(value) <= MAX_FIELD_NUMBER) ||
    (typeof value === "string" && isSafeText(value)),
  {
    error: (issue) =>
      typeof issue.input === "string" ? expectedSafeText(issue) : expectedFieldValue(issue),
  },
);

export const presetSpecificationSchema = strictBlock({
  name: safeText(),
  implementation: z.enum(PRESET_IMPLEMENTATIONS, {
    error: expected(invalidChoice("custom-format implementation", PRESET_IMPLEMENTATIONS)),
  }),
  negate: boolean(),
  required: boolean(),
  fields: namedEntries(fieldValue).superRefine((fields, ctx) => {
    const count = Object.keys(fields).length;
    if (count === 0 || count > MAX_FIELDS) {
      report(ctx, [], (path) => `Expected 1-${MAX_FIELDS} fields for ${path}`);
    }
  }),
}).superRefine((specification, ctx) => {
  const pattern = specification.fields["value"];
  const isRegex =
    specification.implementation === "ReleaseTitleSpecification" ||
    specification.implementation === "ReleaseGroupSpecification";
  if (!isRegex || typeof pattern !== "string") return;
  const problem = regexProblem(pattern);
  if (problem !== undefined) report(ctx, ["fields", "value"], (path) => `${problem} at ${path}`);
});

export const presetCustomFormatSchema = strictBlock({
  name: safeText(),
  includeCustomFormatWhenRenaming: boolean(),
  specifications: boundedList(presetSpecificationSchema).superRefine((specifications, ctx) =>
    reportDuplicates(
      specifications.map(({ name }, index) => ({ name, path: [index] })),
      ctx,
    ),
  ),
});

// ── Quality profiles ──

const qualitySchema = strictBlock({
  kind: z.literal("quality"),
  name: safeText(),
  allowed: boolean(),
});

/** One quality, or a group of them that Lidarr treats as equal. */
export type PresetQualityItem =
  | z.output<typeof qualitySchema>
  | { kind: "group"; name: string; allowed: boolean; items: PresetQualityItem[] };

/** Levels are built up to the depth limit instead of recursively; see `ruleTree`. */
function qualityTree(): z.ZodType<PresetQualityItem> {
  let item: z.ZodType<PresetQualityItem> = z.custom<PresetQualityItem>(() => false, {
    error: expected(() => `Quality tree exceeds depth ${MAX_QUALITY_DEPTH}`),
  });
  for (let level = 0; level < MAX_QUALITY_DEPTH; level += 1) {
    const group = strictBlock({
      kind: z.literal("group"),
      name: safeText(),
      allowed: boolean(),
      items: boundedList(item),
    });
    item = objectThen(tagged("kind", "quality item kind", [qualitySchema, group]));
  }
  return item;
}

function flattenQualities(
  items: readonly PresetQualityItem[],
  path: PropertyKey[],
): { name: string; path: PropertyKey[] }[] {
  return items.flatMap((item, index) => [
    { name: item.name, path: [...path, index, "name"] },
    ...(item.kind === "group" ? flattenQualities(item.items, [...path, index, "items"]) : []),
  ]);
}

const score = () => safeInteger(-MAX_SCORE, MAX_SCORE);

export const presetFormatScoreSchema = strictBlock({
  customFormatName: safeText(),
  score: score(),
});

export const presetQualityProfileSchema = strictBlock({
  name: safeText(),
  upgradeAllowed: boolean(),
  cutoff: safeText(),
  items: boundedList(qualityTree()),
  minFormatScore: score(),
  cutoffFormatScore: score(),
  formatScores: boundedList(presetFormatScoreSchema, 0).superRefine((scores, ctx) =>
    reportDuplicates(
      scores.map(({ customFormatName }, index) => ({ name: customFormatName, path: [index] })),
      ctx,
    ),
  ),
}).superRefine((profile, ctx) => {
  const qualities = flattenQualities(profile.items, ["items"]);
  reportDuplicates(qualities, ctx);
  const cutoff = normalizedName(profile.cutoff);
  if (!qualities.some(({ name }) => normalizedName(name) === cutoff)) {
    report(ctx, ["cutoff"], (path) => `Unresolved cutoff at ${path}`);
  }
  if (profile.cutoffFormatScore < profile.minFormatScore) {
    report(
      ctx,
      ["cutoffFormatScore"],
      (path) => `Cutoff format score must be at least the minimum format score at ${path}`,
    );
  }
});

// ── Naming ──

/** A naming template that stays inside the library folder and has balanced braces. */
const pathTemplate = (token: "track" | "artist", hasRequiredTokens: (value: string) => boolean) =>
  safeText()
    .refine(
      (value) =>
        !/^(?:[\\/]|[a-z]:[\\/])/iu.test(value) &&
        !/(?:^|[\\/])\.{1,2}(?:[\\/]|$)/u.test(value) &&
        !/[{}]/u.test(value.replace(/\{[^{}]+\}/gu, "")),
      { error: expected((path) => `Unsafe path template at ${path}`) },
    )
    .refine(hasRequiredTokens, {
      error: expected((path) => `Missing required ${token} tokens at ${path}`),
    });

const trackTemplate = () =>
  pathTemplate(
    "track",
    (value) =>
      (/\{track title\}/iu.test(value) && /\{track(?::[^}]*)?\}/iu.test(value)) ||
      /\{original (?:title|filename)\}/iu.test(value),
  );

/** Complete persisted Lidarr naming policy. Derived legacy display fields are excluded. */
export const presetNamingSchema = strictBlock({
  renameTracks: boolean(),
  replaceIllegalCharacters: boolean(),
  colonReplacementFormat: safeInteger(0, 4),
  standardTrackFormat: trackTemplate(),
  multiDiscTrackFormat: trackTemplate(),
  artistFolderFormat: pathTemplate("artist", (value) => /\{artist name\}/iu.test(value)),
});

// ── Packs ──

/** One strict, self-contained configured Lidarr preset pack. */
export const presetPackSchema = strictBlock({
  /** Positive pack version used in provenance and machine output. */
  version: safeInteger(1, Number.MAX_SAFE_INTEGER),
  description: safeText(),
  assumptions: boundedList(safeText()),
  consequences: boundedList(safeText()),
  capabilities: boundedList(
    z.enum(PRESET_CAPABILITIES, {
      error: expected(invalidChoice("capability", PRESET_CAPABILITIES)),
    }),
    1,
    PRESET_CAPABILITIES.length,
  ).superRefine((capabilities, ctx) =>
    reportDuplicates(
      capabilities.map((name, index) => ({ name, path: [index] })),
      ctx,
    ),
  ),
  customFormats: boundedList(presetCustomFormatSchema).superRefine((formats, ctx) =>
    reportDuplicates(
      formats.map(({ name }, index) => ({ name, path: [index] })),
      ctx,
    ),
  ),
  qualityProfiles: boundedList(presetQualityProfileSchema).superRefine((profiles, ctx) =>
    reportDuplicates(
      profiles.map(({ name }, index) => ({ name, path: [index] })),
      ctx,
    ),
  ),
  naming: presetNamingSchema,
}).superRefine((pack, ctx) => {
  // The naming policy is the one extra managed resource.
  if (pack.customFormats.length + pack.qualityProfiles.length + 1 > MAX_RESOURCES) {
    report(ctx, [], () => `Pack exceeds ${MAX_RESOURCES} managed resources`);
  }
  const formatNames = new Set(pack.customFormats.map(({ name }) => normalizedName(name)));
  pack.qualityProfiles.forEach((profile, profileIndex) =>
    profile.formatScores.forEach(({ customFormatName }, scoreIndex) => {
      if (!formatNames.has(normalizedName(customFormatName))) {
        report(
          ctx,
          ["qualityProfiles", profileIndex, "formatScores", scoreIndex, "customFormatName"],
          (path) => `Unknown custom format at ${path}`,
        );
      }
    }),
  );
});

const packsSchema = namedEntries(presetPackSchema).superRefine((packs, ctx) => {
  const entries = Object.entries(packs);
  if (entries.length === 0 || entries.length > MAX_PACKS) {
    report(ctx, [], () => `Expected 1-${MAX_PACKS} configured packs`);
  }
  let qualityNodes = 0;
  for (const [id, pack] of entries) {
    if (!PACK_ID.test(id)) {
      report(ctx, [id], (path) => `Invalid configured pack ID at ${path}`);
    } else if (BUILTIN_PACK_IDS.has(id)) {
      report(ctx, [id], () => `Configured pack shadows built-in ${id}`);
    }
    for (const profile of pack.qualityProfiles) {
      qualityNodes += flattenQualities(profile.items, []).length;
    }
  }
  if (qualityNodes > MAX_QUALITY_NODES) {
    report(ctx, [], () => `Quality tree exceeds ${MAX_QUALITY_NODES} nodes`);
  }
});

/** Exact configured-pack collection under `lidarr.profilePresets`. */
export const profilePresetsSchema = z
  .unknown()
  .superRefine(checkRawTree)
  .pipe(strictBlock({ packs: packsSchema }));
