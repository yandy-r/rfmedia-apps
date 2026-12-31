import { describe, expect, it } from "vitest";
import {
  createIntArgParser,
  hasRangeSuffix,
  parseFloatArg,
  parsePathWithRange,
  resolveWorkerCount,
} from "./command-args.js";
import { InvalidNumericArgumentError } from "./errors.js";
import { getDefaultWorkers } from "./parallel.js";

describe("parsePathWithRange", () => {
  it.each([
    ["/music/Album", { path: "/music/Album" }],
    ["/music/Album,001-005", { path: "/music/Album", range: { start: 1, end: 5, padWidth: 3 } }],
    ["/music/Me, Myself", { path: "/music/Me, Myself" }],
    ["/music/A,B,1-2", { path: "/music/A,B", range: { start: 1, end: 2, padWidth: 1 } }],
    ["/music/Album,005-001", { path: "/music/Album,005-001" }],
  ])("parses %s", (input, expected) => {
    expect(parsePathWithRange(input)).toEqual(expected);
  });
});

describe("hasRangeSuffix", () => {
  it.each([
    ["/music/Album", false],
    ["/music/Me, Myself", false],
    ["/music/Album,001-005", true],
    // Format check only: a reversed range still counts as a suffix.
    ["/music/Album,005-001", true],
  ])("%s -> %s", (input, expected) => {
    expect(hasRangeSuffix(input)).toBe(expected);
  });
});

describe("resolveWorkerCount", () => {
  it("prefers the CLI value, then config, then the default", () => {
    expect(resolveWorkerCount(2, 3)).toBe(2);
    expect(resolveWorkerCount(undefined, 3)).toBe(3);
    expect(resolveWorkerCount()).toBe(getDefaultWorkers());
  });

  it("clamps out-of-range values instead of rejecting them", () => {
    expect(resolveWorkerCount(0, 3)).toBe(1);
    expect(resolveWorkerCount(undefined, 999)).toBe(8);
  });
});

describe("numeric option parsers", () => {
  it("parses integers and names the option on failure", () => {
    const parse = createIntArgParser("--workers");
    expect(parse("4")).toBe(4);
    expect(() => parse("abc")).toThrow(
      new InvalidNumericArgumentError("--workers", "abc", "expected an integer"),
    );
  });

  it("accepts ratings from 1.0 to 5.0 only", () => {
    expect(parseFloatArg("1", "--min-stars")).toBe(1);
    expect(parseFloatArg("3.5", "--min-stars")).toBe(3.5);
    expect(parseFloatArg("5", "--min-stars")).toBe(5);
    for (const value of ["abc", "0.5", "5.5"]) {
      expect(() => parseFloatArg(value, "--min-stars")).toThrow(InvalidNumericArgumentError);
    }
    expect(() => parseFloatArg("abc", "--min-stars")).toThrow(
      "Invalid value 'abc' for --min-stars: expected a numeric value",
    );
    expect(() => parseFloatArg("5.5", "--min-stars")).toThrow(
      "Invalid value '5.5' for --min-stars: out of range",
    );
  });
});
