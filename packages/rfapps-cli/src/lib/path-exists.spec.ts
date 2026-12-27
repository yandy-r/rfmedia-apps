import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pathExists } from "./path-exists.js";

describe("pathExists", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rfapps-path-exists-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("is true for an existing file or directory", async () => {
    const file = join(dir, "file");
    await writeFile(file, "");

    expect(await pathExists(file)).toBe(true);
    expect(await pathExists(dir)).toBe(true);
  });

  it("is false for a missing path", async () => {
    expect(await pathExists(join(dir, "missing"))).toBe(false);
  });
});
