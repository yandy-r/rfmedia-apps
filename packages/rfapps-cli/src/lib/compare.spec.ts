import { describe, expect, it } from "vitest";
import { compareCodePoint } from "./compare.js";

describe("compareCodePoint", () => {
  it("orders by raw string value, not locale", () => {
    expect(["b", "a", "B", "é"].sort(compareCodePoint)).toEqual(["B", "a", "b", "é"]);
  });

  it("returns 0 for equal strings", () => {
    expect(compareCodePoint("a", "a")).toBe(0);
  });
});
