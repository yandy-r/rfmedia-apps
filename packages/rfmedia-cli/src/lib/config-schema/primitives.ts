/**
 * Building blocks for the config schema: leaf types, object shapes, and the
 * one place a zod issue becomes a {@link ConfigError}.
 *
 * Every message names the field path and what was expected there. Schemas
 * describe the expectation; the path is only known once parsing finishes, so
 * it is passed in rather than written into each schema.
 */

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import * as z from "zod";
import { ConfigError, describeType } from "../config-validation.js";
import { normalizeHttpUrl } from "../http-url.js";

/** Writes one error message for the value found at a formatted config path. */
type Describe = (path: string, input: unknown) => string;

const MAX_SHOWN_LENGTH = 200;
const PLAIN_SEGMENT = /^[A-Za-z0-9_$][A-Za-z0-9_$-]*$/u;
const UNSAFE_IN_QUOTES = /[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** Control and bidirectional characters that can forge or hide terminal output. */
export const TERMINAL_UNSAFE_TEXT =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

/** Quotes text and escapes every character that could disturb a terminal. */
function escapeText(text: string): string {
  return JSON.stringify(text).replace(
    UNSAFE_IN_QUOTES,
    (character) => `\\u${character.codePointAt(0)!.toString(16).padStart(4, "0")}`,
  );
}

/**
 * Formats a zod path as `plex.libraries[0].path`. User-chosen keys that are not
 * plain words are quoted and escaped: `policy.overrides["discovery-seed:plex:1"]`.
 */
export function formatConfigPath(segments: readonly PropertyKey[]): string {
  return segments.reduce<string>((path, segment) => {
    if (typeof segment === "number") return `${path}[${segment}]`;
    const key = String(segment);
    if (!PLAIN_SEGMENT.test(key)) return `${path}[${escapeText(key)}]`;
    return path === "" ? key : `${path}.${key}`;
  }, "");
}

/**
 * Shows a rejected scalar as written (`NaN`, `-5`), and anything else by type.
 * Long or terminal-unsafe text is shortened and escaped.
 */
export function showValue(value: unknown): string {
  if (typeof value === "object" && value !== null) return describeType(value);
  const shown = String(value);
  const short = shown.length > MAX_SHOWN_LENGTH ? `${shown.slice(0, MAX_SHOWN_LENGTH)}…` : shown;
  return TERMINAL_UNSAFE_TEXT.test(short) ? escapeText(short) : short;
}

/** Adapts a message writer to zod's `error` option, reporting absent values as missing. */
export function expected(describe: Describe): (issue: z.core.$ZodRawIssue) => string {
  return (issue) => {
    const path = issue.path ?? [];
    if (issue.input === undefined && path.length > 0) {
      const field = String(path[path.length - 1]);
      return `Missing required field '${field}' at ${formatConfigPath(path.slice(0, -1))}`;
    }
    return describe(formatConfigPath(path), issue.input);
  };
}

/** Reports a cross-field problem from a `superRefine`, at a path relative to that schema. */
export function report(
  ctx: z.core.$RefinementCtx,
  path: PropertyKey[],
  describe: (path: string) => string,
): void {
  ctx.addIssue({ code: "custom", path, params: { describe } });
}

/**
 * Converts a failed parse to the first error worth showing. An unknown key wins:
 * it is usually a typo that explains the other issues.
 */
export function toConfigError(error: z.ZodError, configPath: string): ConfigError {
  const issue =
    error.issues.find((candidate) => candidate.code === "unrecognized_keys") ?? error.issues[0]!;
  const segments =
    issue.code === "unrecognized_keys" ? [...issue.path, issue.keys[0]!] : issue.path;
  const path = formatConfigPath(segments);
  const describe: unknown = issue.code === "custom" ? issue.params?.["describe"] : undefined;
  const message =
    typeof describe === "function" ? (describe as (path: string) => string)(path) : issue.message;
  return new ConfigError(message, configPath, path === "" ? undefined : path);
}

// ── Leaf types ──

export const boolean = () =>
  z.boolean({
    error: expected((path, input) => `Expected boolean for ${path}, got ${describeType(input)}`),
  });

/** Any finite number. */
export const number = () =>
  z.number({
    error: expected((path, input) => `Expected number for ${path}, got ${showValue(input)}`),
  });

/** A number within an inclusive range. */
export const numberBetween = (
  minimum: number,
  maximum: number,
  range = `${minimum} and ${maximum}`,
) =>
  z
    .number({
      error: expected(
        (path, input) => `Expected number between ${range} for ${path}, got ${showValue(input)}`,
      ),
    })
    .min(minimum)
    .max(maximum);

/** A star rating; half stars and other fractions are allowed. */
export const starRating = () => numberBetween(1, 5, "1.0 and 5.0");

export const positiveInteger = () =>
  z
    .int({
      error: expected(
        (path, input) => `Expected positive integer for ${path}, got ${showValue(input)}`,
      ),
    })
    .min(1);

export const nonNegativeInteger = () =>
  z
    .int({
      error: expected(
        (path, input) => `Expected non-negative integer for ${path}, got ${showValue(input)}`,
      ),
    })
    .min(0);

/** An integer within an inclusive range. */
export const integerBetween = (minimum: number, maximum: number) =>
  z
    .int({
      error: expected(
        (path, input) =>
          `Expected integer between ${minimum} and ${maximum} for ${path}, got ${showValue(input)}`,
      ),
    })
    .min(minimum)
    .max(maximum);

/** A string with at least one non-whitespace character. */
export const text = () =>
  z
    .string({
      error: expected(
        (path, input) => `Expected non-empty string for ${path}, got ${describeType(input)}`,
      ),
    })
    .refine((value) => value.trim() !== "");

/** A list of strings; blank entries are dropped. */
export const textList = () =>
  z
    .array(
      z.string({
        error: expected((path, input) => `Expected string for ${path}, got ${describeType(input)}`),
      }),
      { error: expected((path) => `Expected array of strings for ${path}`) },
    )
    .transform((values) => values.filter((value) => value.trim() !== ""));

/** A list whose entries are each validated by `item`. */
export const list = <T extends z.ZodType>(item: T) =>
  z.array(item, {
    error: expected((path, input) => `Expected array for ${path}, got ${describeType(input)}`),
  });

export const httpUrl = () =>
  z
    .string({
      error: expected(
        (path, input) => `Expected non-empty URL string for ${path}, got ${describeType(input)}`,
      ),
    })
    .refine((value) => value.trim() !== "", { abort: true })
    .refine((value) => normalizeHttpUrl(value).ok, {
      error: expected(
        (path, input) =>
          `Invalid URL format for ${path}: ${showValue(input)}. Must be http:// or https://`,
      ),
    });

/** The message for a value outside a fixed set. */
export const invalidChoice =
  (label: string, values: readonly string[]): Describe =>
  (path, input) =>
    `Invalid ${label} for ${path}: ${showValue(input)}. Valid values: ${values.join(", ")}`;

/** One of a fixed set of strings; `label` names the set, e.g. "convert format". */
export const oneOf = <const T extends readonly [string, ...string[]]>(label: string, values: T) =>
  z.enum(values, {
    error: expected(invalidChoice(label, values)),
  });

/** Expands a leading `~` to the home directory, leaving the rest of the path as written. */
export function expandHome(filePath: string): string {
  return filePath.replace(/^~/u, () => homedir());
}

/** Resolves a path, expanding a leading `~` to the home directory. */
export function expandPath(filePath: string): string {
  if (filePath === "~") return homedir();
  if (filePath.startsWith("~/")) return join(homedir(), filePath.slice(2));
  return resolve(filePath);
}

// ── Objects ──

const expectedNestedObject = expected(
  (path, input) => `Expected object for ${path}, got ${describeType(input)}`,
);

const expectedObject = (issue: z.core.$ZodRawIssue): string =>
  issue.path?.length === 1
    ? `${formatConfigPath(issue.path)} must be an object`
    : expectedNestedObject(issue);

/** A config section or nested object. Unknown keys are ignored. */
export const block = <S extends z.ZodRawShape>(shape: S) =>
  z.object(shape, { error: expectedObject });

/** A config section or nested object that rejects unknown keys, so a typo cannot silently disable a setting. */
export const strictBlock = <S extends z.ZodRawShape>(shape: S) =>
  z.strictObject(shape, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `Unknown property ${formatConfigPath([...(issue.path ?? []), issue.keys[0]!])}`
        : expectedObject(issue),
  });

/** Names chosen by the user, each mapped to a value validated by `entry`. */
export const namedEntries = <T extends z.ZodType>(entry: T) =>
  z.record(z.string(), entry, { error: expectedObject });

/**
 * Objects told apart by the value of `tag`; `label` names that value in errors.
 * Nest these to dispatch on more than one field.
 */
export const tagged = <T extends readonly [z.ZodType, ...z.ZodType[]]>(
  tag: string,
  label: string,
  options: T,
) =>
  z.discriminatedUnion(tag, options as unknown as [z.core.$ZodTypeDiscriminable], {
    error: (issue) => {
      const known: unknown[] = Array.isArray(issue["options"]) ? issue["options"] : [];
      const input = (issue.input as Record<string, unknown>)[tag];
      return expected(invalidChoice(label, known.map(String)))({ ...issue, input });
    },
  }) as unknown as z.ZodType<z.output<T[number]>>;

/** Requires a plain object before `schema`, which would report a list as an object missing its tag. */
export const objectThen = <T extends z.ZodType>(schema: T) =>
  z
    .custom<object>(
      (value) => typeof value === "object" && value !== null && !Array.isArray(value),
      { error: expectedObject },
    )
    .pipe(schema as unknown as z.ZodType<z.output<T>, object>);
