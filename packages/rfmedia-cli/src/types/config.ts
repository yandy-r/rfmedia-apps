/**
 * Configuration file type definitions for rfmedia CLI, derived from the zod
 * schemas in `lib/config-schema/`. Field documentation and limits live there.
 *
 * Users can define default options via JSON config files at multiple locations.
 * CLI options always take precedence over config file values.
 */

import type * as z from "zod";
import type {
  commandPluginSchema,
  interactiveSchema,
  pluginsSchema,
} from "../lib/config-schema/general.js";
import type { configSchema } from "../lib/config-schema/index.js";
import type {
  lidarrCascadeAnalysisSchema,
  lidarrResilienceSchema,
  lidarrSchedulerLaneSchema,
  lidarrSchedulerSchema,
  lidarrSchema,
} from "../lib/config-schema/lidarr.js";
import type { presetPackSchema } from "../lib/config-schema/lidarr-presets.js";
import type {
  plexAuthSchema,
  plexCacheSchema,
  plexLibrarySchema,
  plexSchema,
} from "../lib/config-schema/plex.js";
import type {
  lastFmSchema,
  policyOverrideSchema,
  policySchema,
} from "../lib/config-schema/policy.js";
import type { DeepReadonly } from "./deep-readonly.js";

/**
 * Root configuration file structure.
 * Each command can have its own section with default options.
 */
export type ConfigFile = z.output<typeof configSchema>;

/**
 * Result of loading configuration from the filesystem.
 */
export interface ConfigLoadResult {
  /** Loaded configuration (empty object if no config found) */
  config: ConfigFile;
  /** Path the config was loaded from, if any */
  loadedFrom?: string;
  /** All paths that were searched */
  searchedPaths: string[];
}

/**
 * Maps a local filesystem path prefix to a Plex library name.
 * Used for automatic library detection based on destination path.
 */
export type PlexLibraryMapping = z.output<typeof plexLibrarySchema>;

/**
 * Cache configuration for Plex API responses.
 * Note: This defines configuration only; actual caching is implemented separately.
 */
export type PlexCacheConfig = z.output<typeof plexCacheSchema>;

/**
 * Plex credential-source policy. All fields are optional.
 *
 * Fields are deliberately mutable: `validatePlexConfigOptions` builds a
 * `PlexConfigOptions` literal and assigns validated keys by mutation.
 */
export type PlexAuthConfigOptions = z.output<typeof plexAuthSchema>;

/**
 * Configuration options for Plex Media Server integration.
 * Enables automatic library scanning after copy operations complete.
 */
export type PlexConfigOptions = z.output<typeof plexSchema>;

/**
 * Resilience tuning knobs for the Lidarr integration.
 * All keys are optional and config-only (no CLI flags); defaults are applied
 * at the consumption site with `??` — never written back into config.
 */
export type LidarrResilienceConfigOptions = z.output<typeof lidarrResilienceSchema>;

/** Optional overrides for one Lidarr scheduler execution lane. */
export type LidarrSchedulerLaneConfigOptions = z.output<typeof lidarrSchedulerLaneSchema>;

/** Scheduler isolation, budget, and retry overrides for Lidarr execution lanes. */
export type LidarrSchedulerConfigOptions = z.output<typeof lidarrSchedulerSchema>;

/** Static per-plan allowances and modelling assumptions for Lidarr cascade analysis. */
export type LidarrCascadeAnalysisConfigOptions = DeepReadonly<
  z.output<typeof lidarrCascadeAnalysisSchema>
>;

/** One strict, self-contained configured Lidarr preset pack. */
export type LidarrConfiguredPresetPack = DeepReadonly<z.output<typeof presetPackSchema>>;

/**
 * Configuration options for Lidarr music-management integration.
 * Provides connection settings for the `rfmedia lidarr` command namespace.
 */
export type LidarrConfigOptions = z.output<typeof lidarrSchema>;

/** Configuration for the fixed Last.fm discovery boundary. */
export type LastFmConfigOptions = DeepReadonly<z.output<typeof lastFmSchema>>;

/** One durable, evidence-bound operator decision override. */
export type PolicyOverrideConfigOptions = DeepReadonly<z.output<typeof policyOverrideSchema>>;

/** Consumption-driven Lidarr policy engine options. */
export type PolicyConfigOptions = DeepReadonly<z.output<typeof policySchema>>;

/**
 * Configuration options for interactive selection UI.
 * Controls pagination for the ink-based MultiSelect components.
 */
export type InteractiveConfig = DeepReadonly<z.output<typeof interactiveSchema>>;

/**
 * Configuration options for the plugin system.
 * Controls plugin loading, directories, and external command integrations.
 */
export type PluginsConfigOptions = z.output<typeof pluginsSchema>;

/**
 * Configuration for an external command plugin.
 * Allows integrating external tools like beets or MusicBrainz Picard without writing code.
 */
export type ExternalCommandPluginConfig = z.output<typeof commandPluginSchema>;
