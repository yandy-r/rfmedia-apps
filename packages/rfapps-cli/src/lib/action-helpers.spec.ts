import { beforeEach, describe, expect, it, vi } from "vitest";

const dockerMocks = vi.hoisted(() => ({
  inspectContainers: vi.fn(),
}));

const commonMocks = vi.hoisted(() => ({
  logDebug: vi.fn(),
}));

const configMocks = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  applyCliOverrides: vi.fn(),
}));

const servicesMocks = vi.hoisted(() => ({
  isValidProfile: vi.fn(),
}));

const interactiveMocks = vi.hoisted(() => ({
  resolveServicesWithInteractive: vi.fn(),
}));

vi.mock("./docker.js", () => dockerMocks);
vi.mock("@rfmedia/common", () => commonMocks);
vi.mock("./config.js", () => configMocks);
vi.mock("./services.js", () => servicesMocks);
vi.mock("./interactive-selection.js", () => interactiveMocks);

import { inspectContainersWithRetry, resolveActionContext } from "./action-helpers.js";
import { ProfileNotFoundError } from "./errors.js";

describe("action helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns container image tags as soon as all requested services are inspected", async () => {
    dockerMocks.inspectContainers.mockResolvedValue([
      { Name: "/plex", Config: { Image: "plex:latest" } },
      { Name: "/sonarr", Config: { Image: "sonarr:latest" } },
    ]);

    await expect(inspectContainersWithRetry(["plex", "sonarr"])).resolves.toEqual(
      new Map([
        ["plex", "plex:latest"],
        ["sonarr", "sonarr:latest"],
      ]),
    );
    expect(dockerMocks.inspectContainers).toHaveBeenCalledTimes(1);
    expect(dockerMocks.inspectContainers).toHaveBeenCalledWith(["plex", "sonarr"], {});
  });

  it("retries incomplete inspection results with increasing delays", async () => {
    vi.useFakeTimers();
    const execution = {
      cwd: "/reviewed/project",
      env: { PATH: "/usr/bin", DOCKER_CONTEXT: "reviewed" },
      replaceEnv: true,
    };
    dockerMocks.inspectContainers
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ Name: "/plex", Config: { Image: "plex:v2" } }]);

    const resultPromise = inspectContainersWithRetry(["plex"], 2, 25, execution);
    await vi.advanceTimersByTimeAsync(25);

    await expect(resultPromise).resolves.toEqual(new Map([["plex", "plex:v2"]]));
    expect(dockerMocks.inspectContainers).toHaveBeenCalledTimes(2);
    expect(dockerMocks.inspectContainers).toHaveBeenNthCalledWith(1, ["plex"], execution);
    expect(dockerMocks.inspectContainers).toHaveBeenNthCalledWith(2, ["plex"], execution);
    expect(commonMocks.logDebug).toHaveBeenCalledWith(
      "Container inspection attempt 1 incomplete, retrying...",
    );
    vi.useRealTimers();
  });

  it("returns partial results and logs missing services after the final attempt", async () => {
    dockerMocks.inspectContainers.mockResolvedValue([
      { Name: "/plex", Config: { Image: "plex:latest" } },
    ]);

    await expect(inspectContainersWithRetry(["plex", "sonarr"], 1, 1)).resolves.toEqual(
      new Map([["plex", "plex:latest"]]),
    );
    expect(commonMocks.logDebug).toHaveBeenCalledWith("Could not inspect containers for: sonarr");
  });
});

describe("resolveActionContext", () => {
  const loadedConfig = {
    composePath: "/repo/compose.yml",
    profiles: { validProfiles: ["core", "media"] },
  };
  const finalConfig = {
    composePath: "/repo/compose.yml",
    profiles: { validProfiles: ["core", "media"] },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    configMocks.loadConfig.mockResolvedValue(loadedConfig);
    configMocks.applyCliOverrides.mockReturnValue(finalConfig);
    servicesMocks.isValidProfile.mockReturnValue(true);
    interactiveMocks.resolveServicesWithInteractive.mockResolvedValue({
      services: ["plex"],
      profiles: ["media"],
      preSidecarCount: 1,
      sidecarsExpanded: false,
    });
  });

  it("loads config, applies overrides, and resolves services", async () => {
    const envTool = { tool: "none", envFile: ".env" } as const;

    const context = await resolveActionContext({
      service: "plex",
      profile: "media",
      noSidecars: true,
      yes: true,
      composePath: "compose.yml",
      envFile: ".env",
      envTool,
      profileMode: "strict",
    });

    expect(context).toEqual({
      config: loadedConfig,
      finalConfig,
      services: ["plex"],
      profiles: ["media"],
    });
    expect(configMocks.applyCliOverrides).toHaveBeenCalledWith(loadedConfig, {
      composePath: "compose.yml",
      envFile: ".env",
      profile: "media",
      noSidecars: true,
    });
    expect(interactiveMocks.resolveServicesWithInteractive).toHaveBeenCalledWith(
      {
        service: "plex",
        services: undefined,
        group: undefined,
        tag: undefined,
        profile: "media",
        noSidecars: true,
        sidecars: false,
        yes: true,
      },
      finalConfig,
      "/repo/compose.yml",
      process.cwd(),
      { envTool },
    );
  });

  it("throws ProfileNotFoundError for an unknown profile in strict mode", async () => {
    servicesMocks.isValidProfile.mockReturnValue(false);

    await expect(
      resolveActionContext({ profile: "nope", envTool: undefined, profileMode: "strict" }),
    ).rejects.toBeInstanceOf(ProfileNotFoundError);
    expect(configMocks.applyCliOverrides).not.toHaveBeenCalled();
    expect(interactiveMocks.resolveServicesWithInteractive).not.toHaveBeenCalled();
  });

  it("silently drops an unknown profile in lenient mode", async () => {
    servicesMocks.isValidProfile.mockReturnValue(false);

    const context = await resolveActionContext({
      service: "plex",
      profile: "nope",
      envTool: undefined,
      profileMode: "lenient",
    });

    expect(context?.services).toEqual(["plex"]);
    expect(configMocks.applyCliOverrides).toHaveBeenCalledWith(loadedConfig, {
      composePath: undefined,
      envFile: undefined,
      profile: undefined,
      noSidecars: undefined,
    });
    // The resolver still sees the operator's literal profile value.
    expect(interactiveMocks.resolveServicesWithInteractive).toHaveBeenCalledWith(
      expect.objectContaining({ profile: "nope", noSidecars: false, sidecars: undefined }),
      finalConfig,
      "/repo/compose.yml",
      process.cwd(),
      { envTool: undefined },
    );
  });

  it("returns null when the resolver reports a cancelled selection", async () => {
    interactiveMocks.resolveServicesWithInteractive.mockResolvedValue(null);

    await expect(
      resolveActionContext({ envTool: undefined, profileMode: "strict" }),
    ).resolves.toBeNull();
  });

  it("skips service resolution when resolveServices is false", async () => {
    const context = await resolveActionContext({
      composePath: "/plans/compose.yml",
      envTool: undefined,
      profileMode: "lenient",
      resolveServices: false,
    });

    expect(context).toEqual({ config: loadedConfig, finalConfig, services: [], profiles: [] });
    expect(configMocks.applyCliOverrides).toHaveBeenCalledWith(loadedConfig, {
      composePath: "/plans/compose.yml",
      envFile: undefined,
      profile: undefined,
      noSidecars: undefined,
    });
    expect(interactiveMocks.resolveServicesWithInteractive).not.toHaveBeenCalled();
  });
});
