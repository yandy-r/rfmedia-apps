// Options types
export type {
  CopyRange,
  RatingFilter,
  CopyMode,
  ConvertFormat,
  VerificationTier,
  CopyOptions,
  VerifyOptions,
  PathEntry,
  PathsYamlSource,
  PathsYamlDefaults,
  PathsYamlFile,
  ParsedPathsYaml,
  DeleteMode,
  DeleteOptions,
  SelectionLevel,
  SourceSelection,
  CopySelection,
  DeleteSourceSelection,
  DeleteSelection,
} from "./options.js";

// Smart filter types (for nested boolean logic filtering)
export type {
  FilterField,
  FilterOperator,
  SeparationConfig,
  FilterRule,
  FilterGroup,
  SmartFilterRule,
  SmartFilter,
  FiltersConfigOptions,
} from "./filters.js";

// Conflict resolution types (for interactive conflict handling)
export type {
  ConflictStrategy,
  ConflictContext,
  ConflictResolution,
  ConflictResolutionResult,
} from "./conflict.js";

// Watch types
export type { WatchOptions, WatchProcessResult } from "./watch.js";
export { IGNORED_EXTENSIONS } from "./watch.js";

// Config types
export type {
  ConfigFile,
  CopyConfigOptions,
  CleanConfigOptions,
  WatchConfigOptions,
  GlobalConfigOptions,
  ConfigLoadResult,
  PlexConfigOptions,
  PlexAuthConfigOptions,
  PlexDefaultFilters,
  PlexLibraryMapping,
  PlexSyncDefaults,
  PlexPlaylistDefaults,
  PlexCacheConfig,
  DiscoveryConfigOptions,
  LastFmConfigOptions,
  PolicyConfigOptions,
  PolicyRulesConfigOptions,
  PolicyRatingQualityUpgradeConfigOptions,
  PolicyStaleMonitoringConfigOptions,
  PolicyDiscoverySeedConfigOptions,
  LidarrConfigOptions,
  LidarrResilienceConfigOptions,
  LidarrSchedulerConfigOptions,
  LidarrSchedulerLaneConfigOptions,
  LinkVideosConfigOptions,
  UndoConfigOptions,
  TrackingConfigOptions,
  InteractiveConfig,
  PluginsConfigOptions,
  ExternalCommandPluginConfig,
} from "./config.js";

// Plugin types (for plugin system)
export type {
  BeforeCopyContext,
  AfterCopyContext,
  ProcessFileContext,
  AfterBatchContext,
} from "./plugins.js";

// Link-videos types
export type { VideoExtension, LinkVideosOptions, LinkVideosResult } from "./link-videos.js";
export { VIDEO_EXTENSIONS } from "./link-videos.js";

// Result types
export type {
  CopyResult,
  FailedOperation,
  VerifiedFile,
  FixResult,
  VerifyCommandResult,
  DeleteResult,
} from "./results.js";

// Completion types
export type { SupportedShell, CompletionOptions, CompletionResult } from "./completion.js";
export { SUPPORTED_SHELLS } from "./completion.js";

// History types (for undo command)
export type {
  SessionStatus,
  HistoryEntry,
  HistorySession,
  UndoOptions,
  UndoFailure,
  UndoSessionResult,
  UndoResult,
  ListSessionsOptions,
} from "./history.js";

// Plex types (for Plex Media Server query functionality)
export type { PlexMediaType } from "./plex.js";

// Provider-neutral media server domain and adapter types
export type { MediaPage, MediaTrack } from "./media-server.js";

// Provider-neutral media filter vocabulary
export type { MediaFilter } from "./media-filters.js";

// Plex filter types
export type {
  PlexFilterRule,
  PlexFilterGroup,
  PlexSmartFilterRule,
  PlexSmartFilter,
  PlexFiltersConfigOptions,
} from "./plex-filters.js";

/**
 * Supported audio file extensions for detection and processing.
 * All comparisons should be case-insensitive.
 */
export const AUDIO_EXTENSIONS = [
  "flac",
  "wav",
  "mp3",
  "ogg",
  "opus",
  "m4a",
  "aac",
  "wma",
  "aiff",
  "ape",
  "wv",
  "alac",
] as const;

/**
 * Type representing a valid audio file extension.
 */
export type AudioExtension = (typeof AUDIO_EXTENSIONS)[number];

/**
 * Represents an audio file with its metadata.
 */
export interface AudioFile {
  /** Absolute path to the audio file */
  path: string;
  /** File extension without the leading dot (lowercase) */
  extension: string;
  /** Whether the file has a recognized audio extension */
  isAudio: boolean;
}

/**
 * Represents an album directory with its contents.
 */
export interface Album {
  /** Absolute path to the album directory */
  path: string;
  /** Album folder name (without parent path) */
  name: string;
  /** Artist name (parent folder name) */
  artist: string;
  /** List of files in the album directory */
  files: AudioFile[];
  /** Whether the album contains any audio files */
  hasAudioFiles: boolean;
}

/**
 * Represents an artist directory with its albums.
 */
export interface Artist {
  /** Absolute path to the artist directory */
  path: string;
  /** Artist folder name */
  name: string;
  /** List of albums under this artist */
  albums: Album[];
}

/**
 * Normalized rating value (0.0 to 1.0 scale).
 * All format-specific ratings should be converted to this scale internally.
 */
export interface NormalizedRating {
  /** Rating value on 0.0 to 1.0 scale */
  value: number;
  /** Original source of the rating (e.g., 'POPM', 'Vorbis', 'iTunes') */
  source: RatingSource;
  /** Email identifier for POPM ratings (if applicable) */
  email?: string;
  /** Play count from POPM frame (MP3 only) */
  counter?: number;
}

/**
 * Source format of a rating tag.
 */
export type RatingSource = "POPM" | "Vorbis" | "iTunes" | "unknown";

/**
 * Track information with rating for filter mode.
 */
export interface RatedTrack {
  /** Audio file information */
  file: AudioFile;
  /** Normalized rating (null if unrated) */
  rating: NormalizedRating | null;
  /** Album the track belongs to */
  albumName: string;
  /** Artist name */
  artistName: string;
}
