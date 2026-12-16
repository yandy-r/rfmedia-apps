import { Command } from "commander";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dependencyMocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  homedir: vi.fn(() => "/home/test"),
  generateCompletionScript: vi.fn(() => "# rfapps script"),
  logInfo: vi.fn(),
  logSuccess: vi.fn(),
  logDebug: vi.fn(),
  logWarn: vi.fn(),
  outputFormattedError: vi.fn(),
}));

vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  mkdir: dependencyMocks.mkdir,
  writeFile: dependencyMocks.writeFile,
}));
vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: dependencyMocks.homedir,
}));
vi.mock("@rfmedia/common/completion", () => ({
  generateCompletionScript: dependencyMocks.generateCompletionScript,
}));
vi.mock("@rfmedia/common", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@rfmedia/common")>()),
  logInfo: dependencyMocks.logInfo,
  logSuccess: dependencyMocks.logSuccess,
  logDebug: dependencyMocks.logDebug,
  logWarn: dependencyMocks.logWarn,
  outputFormattedError: dependencyMocks.outputFormattedError,
}));
vi.mock("../lib/config.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/config.js")>()),
  loadConfig: vi.fn(),
}));

import type { ValueHints } from "@rfmedia/common/completion";

import { loadConfig } from "../lib/config.js";
import { ConfigNotFoundError, InvalidArgumentError } from "../lib/errors.js";
import { buildTagIndex } from "../lib/tags/tag-index.js";
import type { RfappsConfig } from "../types/index.js";
import { executeCompletion } from "./completion.js";

const shells = ["bash", "zsh", "fish"] as const;
const program = new Command("rfapps");

const mockConfig: RfappsConfig = {
  composePath: "compose.yml",
  envFile: ".env",
  profiles: {
    defaultProfile: "core",
    validProfiles: ["core", "all"],
    mapping: {
      traefik: "core",
      plex: "media",
      sonarr: "arr-stack",
      radarr: "arr-stack",
    },
  },
  sidecars: { enabled: true, mapping: {} },
  groups: { core: ["traefik"] },
  // Service-keyed, exactly like profiles.mapping: completion must offer
  // the VALUES (ancestor-closed), never these keys.
  tags: {
    mapping: {
      traefik: ["infrastructure/core/networking"],
      plex: ["media/streaming"],
      sonarr: ["media/automation/arr"],
    },
  },
  healthCheck: { timeout: 30, interval: 5, retries: 3, waitForReady: true },
  envTool: { tool: "none" },
  docker: {},
  interactive: { pageSize: 10 },
  state: { enabled: true },
  parallel: { enabled: false, workers: 4 },
};

/** Runs the action and returns the value hints it hands to the generator. */
async function hintsFor(config: unknown = mockConfig): Promise<ValueHints> {
  vi.mocked(loadConfig).mockResolvedValue(config as RfappsConfig);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await executeCompletion("bash", {}, program);
  log.mockRestore();
  const call = dependencyMocks.generateCompletionScript.mock.lastCall as unknown as
    | [string, Command, ValueHints]
    | undefined;
  if (call === undefined) throw new Error("no script was generated");
  return call[2];
}

describe("completion action", () => {
  const originalShell = process.env["SHELL"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadConfig).mockResolvedValue(mockConfig);
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env["SHELL"] = originalShell;
    process.exitCode = undefined;
  });

  it("takes service, group and profile names from the configuration", async () => {
    const hints = await hintsFor();
    expect(hints["--service"]?.words).toEqual(["traefik", "plex", "sonarr", "radarr"]);
    expect(hints["--service"]?.command).toContain("docker compose config --no-interpolate");
    expect(hints["--services"]).toEqual({ ...hints["--service"], list: true });
    expect(hints["--group"]?.words).toEqual(["core"]);
    expect(hints["--profile"]?.words).toEqual(["core", "all"]);
  });

  it("offers exactly the tag universe buildTagIndex accepts", async () => {
    // Completion must never offer a value `rfapps stop --tag <value>` rejects.
    const { index } = buildTagIndex({
      mapping: mockConfig.tags?.mapping ?? {},
      universe: Object.keys(mockConfig.profiles.mapping),
      source: "/repo/rfapps.config.yaml",
    });
    const { words } = (await hintsFor())["--tag"] ?? {};
    expect(words).toEqual([...index.allTags]);
    expect(words).toContain("media/automation");
  });

  it.each<[string, unknown]>([
    ["no tags section", undefined],
    ["an undefined mapping", { mapping: undefined }],
    ["a null mapping", { mapping: null }],
    ["an empty mapping", { mapping: {} }],
  ])("offers no tags and stays silent for %s", async (_label, tags) => {
    expect((await hintsFor({ ...mockConfig, tags }))["--tag"]?.words).toEqual([]);
    expect(dependencyMocks.logWarn).not.toHaveBeenCalled();
  });

  // Completion is sourced from shell startup, so a malformed taxonomy must degrade with a
  // warning rather than throw. One bad entry invalidates the whole mapping for the selector.
  it.each<[string, unknown]>([
    ["scalar", "media"],
    ["numeric element", ["monitoring", 2024]],
    ["null", null],
    ["nested list", [["media", "streaming"]]],
    ["object", { media: "streaming" }],
  ])("degrades tag values when an entry is malformed: %s", async (_label, entry) => {
    const tags = { mapping: { sonarr: ["media"], plex: entry } };
    expect((await hintsFor({ ...mockConfig, tags }))["--tag"]?.words).toEqual([]);
    const warning = String(dependencyMocks.logWarn.mock.calls[0]?.[0]);
    expect(warning).toContain("tags.mapping");
    expect(warning).toContain("rfapps tag list");
  });

  it.each<[string, unknown, string]>([
    ["number", 42, "number"],
    ["boolean", true, "boolean"],
    ["empty string", "", "string"],
    ["non-empty string", "media", "string"],
    ["list", ["plex", "sonarr"], "list"],
  ])("names the container when tags.mapping is a %s", async (_label, mapping, shape) => {
    const hints = await hintsFor({ ...mockConfig, tags: { mapping } });
    expect(hints["--tag"]?.words).toEqual([]);
    const warning = String(dependencyMocks.logWarn.mock.calls[0]?.[0]);
    expect(warning).toContain(`tags.mapping must be a mapping`);
    expect(warning).toContain(`(got ${shape})`);
    expect(warning).not.toContain("entry for '0'");
  });

  it("resolves explicit, option, and detected shells and rejects invalid selection", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    await executeCompletion(undefined, { shell: "bash", install: false }, program);
    process.env["SHELL"] = "/bin/zsh";
    await executeCompletion(undefined, { install: false }, program);
    expect(loadConfig).toHaveBeenCalledTimes(2);

    await expect(
      executeCompletion("powershell", { install: false }, program),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
    process.env["SHELL"] = "/bin/unknown";
    await expect(executeCompletion(undefined, { install: false }, program)).rejects.toThrow(
      "Could not detect shell",
    );
  });

  it("rethrows typed config failures and formats unexpected config failures", async () => {
    const typed = new ConfigNotFoundError(["/missing"]);
    vi.mocked(loadConfig).mockRejectedValueOnce(typed);
    await expect(executeCompletion("bash", { install: false }, program)).rejects.toBe(typed);

    vi.mocked(loadConfig).mockRejectedValueOnce(new Error("invalid config"));
    await executeCompletion("bash", { install: false }, program);
    expect(dependencyMocks.outputFormattedError).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
  });

  it("installs each shell script to its canonical path with activation guidance", async () => {
    const expectedPaths = {
      bash: "/home/test/.bash_completion.d/rfapps",
      zsh: "/home/test/.zfunc/_rfapps",
      fish: "/home/test/.config/fish/completions/rfapps.fish",
    } as const;

    for (const shell of shells) {
      vi.clearAllMocks();
      vi.mocked(loadConfig).mockResolvedValue(mockConfig);
      await executeCompletion(shell, { install: true }, program);
      expect(dependencyMocks.mkdir, shell).toHaveBeenCalledWith(
        expect.stringContaining("/home/test/"),
        { recursive: true },
      );
      expect(dependencyMocks.writeFile, shell).toHaveBeenCalledWith(
        expectedPaths[shell],
        expect.stringContaining("rfapps"),
        "utf-8",
      );
      expect(dependencyMocks.logSuccess, shell).toHaveBeenCalledWith(
        expect.stringContaining(`Installed ${shell} completion`),
      );
      expect(dependencyMocks.logInfo, shell).toHaveBeenCalledOnce();
    }
  });

  it("formats installation failures without throwing", async () => {
    dependencyMocks.writeFile.mockRejectedValueOnce(new Error("read-only filesystem"));
    await executeCompletion("bash", { install: true }, program);
    expect(dependencyMocks.outputFormattedError).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
  });
});

describe("completion through the real CLI", () => {
  const cliPath = fileURLToPath(new URL("../cli.ts", import.meta.url));
  const tsx = import.meta.resolve("tsx");
  let directory: string;

  beforeEach(() => {
    directory = fs.mkdtempSync("/tmp/rfapps-completion-");
    fs.writeFileSync(
      `${directory}/rfapps.config.yaml`,
      `profiles:
  defaultProfile: core
  validProfiles: [core, all]
  mapping:
    traefik: core
    plex: core
sidecars:
  mapping: {}
groups:
  web-stack: [traefik]
tags:
  mapping:
    plex: [media/streaming]
`,
    );
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  // Generation validates every hint key against the registered commands, so this also fails
  // when a flag named in `completionHints` is renamed.
  it("generates a working bash script from the registered commands", () => {
    const env = { PATH: process.env["PATH"], HOME: directory };
    const generated = spawnSync(
      process.execPath,
      ["--import", tsx, cliPath, "completion", "bash"],
      { cwd: directory, encoding: "utf8", env },
    );
    expect(generated.stderr).toBe("");
    expect(generated.status).toBe(0);

    const complete = (...words: string[]): string[] => {
      const harness = `${generated.stdout}
COMP_WORDS=(rfapps "$@") COMP_CWORD=$#
_rfapps_completions
printf '%s\\n' "\${COMPREPLY[@]}"`;
      const result = spawnSync("bash", ["--norc", "-c", harness, "bash", ...words], {
        cwd: directory,
        encoding: "utf8",
        env,
      });
      expect(result.stderr).toBe("");
      return result.stdout.split("\n").filter(Boolean);
    };

    expect(complete("de")).toEqual(["deploy", "delete"]);
    expect(complete("deploy", "--service", "pl")).toEqual(["plex"]);
    expect(complete("deploy", "-g", "")).toEqual(["web-stack"]);
    expect(complete("plan", "--tag", "media/s")).toEqual(["media/streaming"]);
    expect(complete("plan", "--scanner", "")).toEqual(["trivy", "grype"]);
    expect(complete("lint", "--fail-on", "")).not.toContain("critical");
    expect(complete("doctor", "--fail-on", "c")).toEqual(["critical"]);
    expect(complete("backup", "--group", "verify", "ver")).toEqual(["verify"]);
    // Deploy-only flags must not leak into rebuild.
    expect(complete("deploy", "--staged")).toEqual(["--staged"]);
    expect(complete("rebuild", "--staged")).toEqual([]);
  });
});
