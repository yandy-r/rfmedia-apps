import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { detectHighestSuffix, listNumberedSuffixDirs } from "./range.js";

const readdir = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", () => ({ readdir }));

function directory(name: string) {
  return { name, isDirectory: () => true };
}

describe("numbered suffix directories", () => {
  it("keeps scan order, the final suffix and its original padding", async () => {
    readdir.mockResolvedValueOnce([
      directory("B-001-0010"),
      directory("A-000"),
      directory("-123"),
      directory("A-12"),
      directory("A-123.flac"),
      directory("A-12x"),
      { name: "file-999", isDirectory: () => false },
    ]);

    expect(await listNumberedSuffixDirs("artist")).toEqual([
      {
        name: "B-001-0010",
        baseName: "B-001",
        suffix: "0010",
        suffixNum: 10,
        path: path.join("artist", "B-001-0010"),
      },
      {
        name: "A-000",
        baseName: "A",
        suffix: "000",
        suffixNum: 0,
        path: path.join("artist", "A-000"),
      },
    ]);
  });

  it("uses the first width for a tied numeric maximum", async () => {
    readdir.mockResolvedValueOnce([directory("Z-0010"), directory("B-010"), directory("A-009")]);
    expect(await detectHighestSuffix("artist")).toEqual({ highestSuffix: 10, padWidth: 4 });
  });

  it("leaves missing directory handling to the caller", async () => {
    const missing = Object.assign(new Error("missing"), { code: "ENOENT" });
    readdir.mockRejectedValueOnce(missing).mockRejectedValueOnce(missing);
    await expect(listNumberedSuffixDirs("artist")).rejects.toBe(missing);
    await expect(detectHighestSuffix("artist")).resolves.toBeNull();
  });

  it("returns null for no matches and propagates read errors", async () => {
    const denied = Object.assign(new Error("denied"), { code: "EACCES" });
    readdir.mockResolvedValueOnce([directory("Album")]).mockRejectedValueOnce(denied);
    await expect(detectHighestSuffix("artist")).resolves.toBeNull();
    await expect(detectHighestSuffix("artist")).rejects.toBe(denied);
  });
});
