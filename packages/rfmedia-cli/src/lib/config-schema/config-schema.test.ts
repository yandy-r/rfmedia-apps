/**
 * Properties that must hold for every setting in the config schema. Individual
 * limits and messages are covered through `validateConfig` in `../config.test.ts`.
 */

import { describe, expect, it } from "vitest";
import * as yaml from "js-yaml";
import { buildConfigTemplate, validateConfig } from "../config.js";
import { ConfigError } from "../config-validation.js";

const CONFIG_PATH = "/test/config.yaml";

const rule = (field: string, operator: string, value: unknown) => ({
  type: "rule",
  field,
  operator,
  value,
});

const override = {
  action: "suppress",
  evidenceFingerprint: `sha256:${"a".repeat(64)}`,
  reason: "Reviewed",
};

const pack = {
  version: 1,
  description: "Studio pack",
  assumptions: ["a"],
  consequences: ["c"],
  capabilities: ["naming-read", "naming-update"],
  customFormats: [
    {
      name: "Studio",
      includeCustomFormatWhenRenaming: true,
      specifications: [
        {
          name: "title",
          implementation: "ReleaseTitleSpecification",
          negate: false,
          required: true,
          fields: { value: "studio|web", size: 3, exact: true },
        },
      ],
    },
  ],
  qualityProfiles: [
    {
      name: "Lossless",
      upgradeAllowed: true,
      cutoff: "FLAC",
      items: [
        { kind: "quality", name: "MP3", allowed: true },
        {
          kind: "group",
          name: "High",
          allowed: true,
          items: [{ kind: "quality", name: "FLAC", allowed: true }],
        },
      ],
      minFormatScore: 0,
      cutoffFormatScore: 5,
      formatScores: [{ customFormatName: "studio", score: 3 }],
    },
  ],
  naming: {
    renameTracks: true,
    replaceIllegalCharacters: true,
    colonReplacementFormat: 1,
    standardTrackFormat: "{Track Title} {track:00}",
    multiDiscTrackFormat: "{Original Title}",
    artistFolderFormat: "{Artist Name}",
  },
};

/** A valid config that uses every section and almost every setting. */
const FULL_CONFIG = {
  copy: {
    outputFolder: "liked",
    hardlink: true,
    force: true,
    conflictStrategy: "skip",
    convertFormat: "mp3",
    workers: 2,
    progress: true,
    albumOnly: true,
    preserveStructure: true,
    albumMode: true,
    trackCompleted: true,
    minStars: 3.5,
    minRating: 50,
    deleteDowngraded: true,
    range: "001-010",
    minDuration: 0,
    maxDuration: 5,
    minBitrate: 1,
    codec: "FLAC",
    minPlays: 0,
    diskSpaceMargin: 2.5,
    requireDiskSpace: true,
    verify: true,
  },
  clean: {
    force: true,
    minFiles: 1,
    exclude: ["a"],
    protect: "protect.txt",
    useTrash: true,
    olderThan: 2,
    depth: 0,
  },
  global: { debug: true },
  plex: {
    url: "http://plex:32400",
    token: "t",
    scanAfterCopy: true,
    libraryName: "Music",
    scanPerSource: true,
    libraries: [{ path: "/music", library: "Music" }],
    pageSize: 10,
    defaultFilters: { minRating: 2, genre: "Rock", minPlays: 1, excludeGenres: ["Pop"] },
    allowedLibraryRoots: ["/music"],
    syncDefaults: { prefer: "plex", onlyRated: true, popmEmail: "e", vorbisScale: "stars" },
    playlistDefaults: { smart: true, updateExisting: true },
    cache: { enabled: true, ttlSeconds: 3 },
    syncRatingsOnCopy: true,
    syncOnCopyDefaults: { popmEmail: "e", vorbisScale: "percent" },
    auth: { mode: "jwt", storePath: "/store", deviceName: "d", refreshMarginSeconds: 60 },
  },
  lidarr: {
    baseUrl: "http://lidarr",
    apiKey: "k",
    timeoutMs: 1,
    resilience: { failureThreshold: 1, retryAttempts: 0, cacheTtlSeconds: 0 },
    scheduler: {
      lanes: {
        "local-only": {
          concurrency: 1,
          operationBudget: 2,
          retryAttempts: 0,
          retryBackoffCapMs: 5,
        },
      },
    },
    cascadeAnalysis: { budgets: { indexerQueries: 1 }, assumptions: { albumsPerArtist: 2 } },
    profilePresets: { packs: { studio: pack } },
  },
  discovery: { lastfm: { apiKey: "k", timeoutMs: 5 } },
  policy: {
    plexLibrary: "Music",
    rules: {
      "rating-quality-upgrade": {
        enabled: true,
        minRating: 4,
        targetQualityProfile: "Lossless",
        maxProposals: 3,
      },
      "stale-monitoring-cleanup": {
        enabled: true,
        maxPlays: 0,
        minDaysSinceLastViewed: 3,
        protectRatingAtOrAbove: 4,
        requireTrackCoverage: true,
        minTrackFileCount: 0,
        maxProposals: 1,
      },
      "discovery-seed": { enabled: false, minRating: 1, minPlays: 0, maxSeeds: 9 },
    },
    overrides: { "discovery-seed:plex:12": override },
  },
  undo: { enabled: true, retentionDays: 1, maxSizeMB: 1, database: "undo.db" },
  tracking: { database: "tracking.db" },
  filters: {
    liked: {
      match: "all",
      rules: [
        rule("rating", ">=", 3),
        rule("genre", "contains", "Rock"),
        rule("year", "==", 1999),
        { type: "group", match: "any", rules: [rule("date_added", "within", "30d")] },
      ],
      separation: { artist: 1, genre: 2, tempo: "alternate", era: "distribute", energy: "wave" },
    },
  },
  plexFilters: {
    high: {
      match: "any",
      library: "Music",
      type: "track",
      limit: 4,
      rules: [
        rule("trackRating", ">=", 4),
        rule("genre", "not_contains", "Pop"),
        rule("minYear", ">=", 1990),
        rule("minPlays", "==", 0),
        { type: "group", match: "all", rules: [rule("title", "==", "x")] },
      ],
    },
  },
  interactive: { artistPageSize: 5, albumPageSize: 6, trackPageSize: 7 },
  plugins: {
    enabled: true,
    directory: "/plugins",
    additionalDirectories: ["/more"],
    disabled: ["z"],
    commands: [
      {
        name: "n",
        command: "c",
        args: ["a"],
        timeout: 3,
        hooks: { afterCopy: true, afterBatch: "x" },
      },
    ],
  },
};

type Container = Record<string, unknown>;

/** Every path to a nested value, as a list of keys. */
function allPaths(value: unknown, prefix: string[] = []): string[][] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const path = [...prefix, key];
    return [path, ...allPaths(child, path)];
  });
}

/** A copy of {@link FULL_CONFIG} with one value replaced. */
function withValue(path: readonly string[], replacement: unknown): unknown {
  const config = structuredClone(FULL_CONFIG);
  const parent = path
    .slice(0, -1)
    .reduce<Container>((at, key) => at[key] as Container, config as Container);
  parent[path[path.length - 1]!] = replacement;
  return config;
}

function configErrorFor(config: unknown): ConfigError | undefined {
  try {
    validateConfig(config, CONFIG_PATH);
    return undefined;
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
}

describe("config schema", () => {
  it("returns a valid config unchanged", () => {
    expect(validateConfig(FULL_CONFIG, CONFIG_PATH)).toEqual(FULL_CONFIG);
  });

  it("names the path and the expectation for a bad value in any setting", () => {
    const hostile = "\u001b[31mred\u202e";

    for (const path of allPaths(FULL_CONFIG)) {
      for (const value of [null, -0.5, Number.NaN, "", hostile, [null], { nested: 1 }, () => {}]) {
        const error = configErrorFor(withValue(path, value));
        if (error === undefined) continue;

        const context = `${path.join("/")} = ${String(value)}: ${error.message}`;
        // The message always locates the problem at or below the top-level section.
        expect(error.propertyPath?.startsWith(path[0]!), context).toBe(true);
        expect(error.message, context).toMatch(
          /^(Expected|Invalid|Missing required|Unknown|Unsafe|Unresolved|Out-of-range|At least one|\w+ must be an object)/,
        );
        expect(error.message, context).not.toMatch(/[\u001b\u202e]/);
      }
    }
  });

  it("rejects null for every setting except a bare plugins key", () => {
    const accepted = allPaths(FULL_CONFIG).filter(
      (path) => configErrorFor(withValue(path, null)) === undefined,
    );

    expect(accepted).toEqual([["plugins"]]);
  });

  it("points at the bad entry of a list", () => {
    expect(configErrorFor({ clean: { exclude: ["ok", 5] } })).toMatchObject({
      propertyPath: "clean.exclude[1]",
      message: "Expected string for clean.exclude[1], got number",
    });
  });

  it("reports an unknown key before other problems", () => {
    const error = configErrorFor({ discovery: { lastfm: { timeoutMs: "soon", apikey: "k" } } });

    expect(error?.propertyPath).toBe("discovery.lastfm.apikey");
    expect(error?.message).toBe("Unknown property discovery.lastfm.apikey");
  });

  it("quotes user-chosen names that are not plain words", () => {
    expect(
      configErrorFor({ filters: { "my \u001b filter": { match: "some" } } })?.propertyPath,
    ).toBe('filters["my \\u001b filter"].match');
  });

  it("only accepts the operators a Plex field supports", () => {
    const filter = (field: string, operator: string, value: unknown) => ({
      plexFilters: { f: { match: "all", rules: [rule(field, operator, value)] } },
    });

    expect(configErrorFor(filter("year", "contains", 1999))?.message).toBe(
      "Invalid operator of a numeric field for plexFilters.f.rules[0].operator: contains. " +
        "Valid values: >=, <=, ==, !=",
    );
    expect(configErrorFor(filter("genre", ">=", "Rock"))?.message).toBe(
      "Invalid operator of a text field for plexFilters.f.rules[0].operator: >=. " +
        "Valid values: contains, not_contains, ==, !=",
    );
  });

  it.each(["filters", "plexFilters"])("limits %s to 20 levels of nesting", (section) => {
    const nested = (levels: number): unknown =>
      levels === 0
        ? rule("genre", "==", "Rock")
        : { type: "group", match: "all", rules: [nested(levels - 1)] };
    const config = (levels: number) => ({
      [section]: { deep: { match: "all", rules: [nested(levels)] } },
    });

    expect(configErrorFor(config(19))).toBeUndefined();
    expect(configErrorFor(config(20))?.message).toContain("nesting depth exceeds maximum of 20");
  });

  describe("lidarr.profilePresets", () => {
    const withPack = (change: (copy: typeof pack) => void) => {
      const copy = structuredClone(pack);
      change(copy);
      return configErrorFor({ lidarr: { profilePresets: { packs: { studio: copy } } } });
    };

    it("limits the quality tree to 10 levels", () => {
      const nested = (levels: number): unknown =>
        levels === 1
          ? { kind: "quality", name: "FLAC", allowed: true }
          : { kind: "group", name: `g${levels}`, allowed: true, items: [nested(levels - 1)] };

      const at = (levels: number) =>
        withPack((copy) => Object.assign(copy.qualityProfiles[0]!, { items: [nested(levels)] }));
      expect(at(10)).toBeUndefined();
      expect(at(11)?.message).toBe("Quality tree exceeds depth 10");
    });

    it("rejects aliases and survives input nested too deep to recurse into", () => {
      const list = ["shared"];
      expect(
        withPack((copy) => Object.assign(copy, { assumptions: list, consequences: list }))?.message,
      ).toContain("Aliases or cycles are not allowed at lidarr.profilePresets.packs.studio.");

      let deep: unknown = [];
      for (let level = 0; level < 100_000; level += 1) deep = [deep];
      expect(withPack((copy) => Object.assign(copy, { naming: deep }))?.propertyPath).toBe(
        "lidarr.profilePresets.packs.studio.naming",
      );
    });

    it.each(["__proto__", "apiKey", "client-secret"])("rejects the field name %s", (name) => {
      const error = withPack((copy) =>
        Object.defineProperty(copy.customFormats[0]!.specifications[0]!.fields, name, {
          value: "x",
          enumerable: true,
        }),
      );

      expect(error?.message).toContain("Unsafe field name");
    });
  });
});

describe("buildConfigTemplate", () => {
  it("lists the starting values recorded in the schema", () => {
    expect(yaml.dump(buildConfigTemplate())).toMatchInlineSnapshot(`
      "copy:
        outputFolder: liked-songs
        hardlink: false
        force: false
        convertFormat: null
        workers: 4
        progress: true
        albumOnly: false
        preserveStructure: false
        albumMode: false
        trackCompleted: false
        minStars: null
        minRating: null
        deleteDowngraded: true
        range: null
        minDuration: null
        maxDuration: null
        minBitrate: null
        codec: null
        minPlays: null
        diskSpaceMargin: 5
        requireDiskSpace: false
      clean:
        force: false
        minFiles: 1
        exclude: []
        protect: null
        useTrash: false
        olderThan: null
        depth: null
      global:
        debug: false
      plex:
        url: http://localhost:32400
        token: YOUR_PLEX_TOKEN
        scanAfterCopy: false
        libraryName: Music
        defaultFilters:
          minRating: null
          genre: null
          minPlays: null
          excludeGenres: []
        playlistDefaults:
          smart: false
          updateExisting: false
        syncDefaults:
          prefer: plex
          onlyRated: false
          popmEmail: null
          vorbisScale: null
        cache:
          enabled: false
          ttlSeconds: 300
      undo:
        enabled: true
        retentionDays: 30
        maxSizeMB: 100
      tracking:
        database: null
      filters:
        liked:
          match: all
          rules:
            - type: rule
              field: rating
              operator: '>='
              value: 3
      interactive:
        artistPageSize: 20
        albumPageSize: 20
        trackPageSize: 25
      "
    `);
  });

  it("is valid once the settings left for the user are removed", () => {
    const chosen: unknown = JSON.parse(JSON.stringify(buildConfigTemplate()), (key, value) =>
      key !== "" && value === null ? undefined : (value as unknown),
    );

    expect(validateConfig(chosen, CONFIG_PATH)).toEqual(chosen);
  });

  it("returns a fresh copy each time", () => {
    buildConfigTemplate().clean!.exclude!.push("changed");

    expect(buildConfigTemplate().clean?.exclude).toEqual([]);
  });
});
