import { afterEach, describe, expect, it, vi } from "vitest";
import { errorMessage, hasErrnoCode, isPlainRecord, isRecord, sleep } from "./utils.js";

class Custom {}

describe("isRecord", () => {
  it.each([[{}], [Object.create(null)], [new Custom()], [new Error("x")]])(
    "accepts non-array object %#",
    (value) => {
      expect(isRecord(value)).toBe(true);
    },
  );

  it.each([[null], [undefined], [[]], ["x"], [1], [() => undefined]])("rejects %#", (value) => {
    expect(isRecord(value)).toBe(false);
  });
});

describe("isPlainRecord", () => {
  it.each([[{}], [Object.create(null)]])("accepts plain object %#", (value) => {
    expect(isPlainRecord(value)).toBe(true);
  });

  it.each([[null], [undefined], [[]], ["x"], [new Custom()], [new Date()], [new Map()]])(
    "rejects %#",
    (value) => {
      expect(isPlainRecord(value)).toBe(false);
    },
  );
});

describe("errorMessage", () => {
  it("returns the message of an Error", () => {
    expect(errorMessage(new TypeError("boom"))).toBe("boom");
  });

  it("stringifies non-Error values", () => {
    expect(errorMessage("boom")).toBe("boom");
    expect(errorMessage(undefined)).toBe("undefined");
  });
});

describe("hasErrnoCode", () => {
  it("matches the code of an Error or error-like object", () => {
    expect(hasErrnoCode(Object.assign(new Error("x"), { code: "ENOENT" }), "ENOENT")).toBe(true);
    expect(hasErrnoCode({ code: "ENOENT" }, "ENOENT")).toBe(true);
  });

  it("matches any of several codes", () => {
    expect(hasErrnoCode({ code: "ENOTDIR" }, "ENOENT", "ENOTDIR")).toBe(true);
  });

  it("rejects other codes, missing codes and non-objects", () => {
    expect(hasErrnoCode({ code: "EACCES" }, "ENOENT")).toBe(false);
    expect(hasErrnoCode({ code: 2 }, "ENOENT")).toBe(false);
    expect(hasErrnoCode(new Error("ENOENT"), "ENOENT")).toBe(false);
    expect(hasErrnoCode(null, "ENOENT")).toBe(false);
    expect(hasErrnoCode("ENOENT", "ENOENT")).toBe(false);
  });
});

describe("sleep", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves only after the delay has elapsed", async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const pending = sleep(100).then(done);

    await vi.advanceTimersByTimeAsync(99);
    expect(done).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(done).toHaveBeenCalledOnce();
  });
});
