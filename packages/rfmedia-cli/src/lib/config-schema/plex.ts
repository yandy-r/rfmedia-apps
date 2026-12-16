import { MEDIA_IDENTITY_MAX_PAGE_SIZE } from "../../types/media-server.js";
import {
  block,
  boolean,
  expandPath,
  httpUrl,
  integerBetween,
  list,
  nonNegativeInteger,
  oneOf,
  positiveInteger,
  starRating,
  text,
  textList,
} from "./primitives.js";
import { templated } from "./template.js";

/**
 * Below one minute the proactive refresh window is smaller than the clock-skew
 * tolerance; above 24 hours every invocation would refresh against an IP-scoped
 * rate-limit budget.
 */
const refreshMarginSeconds = integerBetween(60, 86_400);

/** Vorbis rating scale: 'normalized' (0-1), 'stars' (0-5), 'percent' (0-100) */
const vorbisScale = oneOf("Vorbis rating scale", ["normalized", "stars", "percent"]);

/** Maps a local filesystem path prefix to a Plex library name. */
export const plexLibrarySchema = block({
  /** Local filesystem path prefix (e.g., "/mnt/media/music") */
  path: text(),
  /** Plex library name (e.g., "Music") */
  library: text(),
});

/** Default filters to apply to all Plex queries. */
export const plexDefaultFiltersSchema = block({
  /** Minimum star rating (1-5) for filtering results */
  minRating: templated(starRating(), null),
  /** Genre to filter by */
  genre: templated(text(), null),
  /** Minimum play count for filtering results (0 or higher) */
  minPlays: templated(nonNegativeInteger(), null),
  /** Genres to exclude from results (requires client-side filtering due to Plex API limitations) */
  excludeGenres: templated(textList(), []),
});

/** Default settings for Plex playlist operations. */
export const plexPlaylistDefaultsSchema = block({
  /** Whether to create smart playlists by default */
  smart: templated(boolean(), false),
  /** Whether to update existing playlists by default */
  updateExisting: templated(boolean(), false),
});

/** Default settings for Plex rating sync operations. */
export const plexSyncDefaultsSchema = block({
  /** Conflict resolution: prefer Plex or file rating */
  prefer: templated(oneOf("sync preference", ["plex", "file"]), "plex"),
  /** Only sync tracks that have ratings */
  onlyRated: templated(boolean(), false),
  /** POPM email identifier for MP3 writes */
  popmEmail: templated(text(), null),
  /** Vorbis rating scale: 'normalized' (0-1), 'stars' (0-5), 'percent' (0-100) */
  vorbisScale: templated(vorbisScale, null),
});

/**
 * Cache configuration for Plex API responses.
 * Note: This defines configuration only; actual caching is implemented separately.
 */
export const plexCacheSchema = block({
  /** Whether caching is enabled */
  enabled: templated(boolean(), false),
  /** Cache time-to-live in seconds */
  ttlSeconds: templated(positiveInteger(), 300),
});

/**
 * Default settings for sync-on-copy operations.
 * Used during `plex copy` and `plex playlist export` to write ratings to destination files.
 */
export const plexSyncOnCopyDefaultsSchema = block({
  /** POPM email identifier for MP3 rating writes (default: 'no@email') */
  popmEmail: text().optional(),
  /** Vorbis rating scale: 'normalized' (0-1), 'stars' (0-5), 'percent' (0-100) */
  vorbisScale: vorbisScale.optional(),
});

/** Plex credential-source policy. Defaults are applied where each value is used. */
export const plexAuthSchema = block({
  /**
   * `"static"` (default) uses the credential from `--plex-token` or `plex.token`.
   * `"jwt"` opts in to the enrolled credential store and never falls back to a
   * static token.
   */
  mode: oneOf("credential mode", ["static", "jwt"]).optional(),
  /** Credential-store path override. Tilde-expanded. A path, never a secret. */
  storePath: text().transform(expandPath).optional(),
  /** Device label shown in plex.tv Authorized Devices. Non-secret. Defaults to the hostname. */
  deviceName: text().optional(),
  /** Proactive refresh margin in seconds (default 300, min 60, max 86_400). */
  refreshMarginSeconds: refreshMarginSeconds.optional(),
});

/** Plex Media Server integration, including library scans after copy operations. */
export const plexSchema = block({
  /** Plex Media Server URL (e.g., "http://localhost:32400") */
  url: templated(httpUrl(), "http://localhost:32400"),
  /** Plex authentication token (X-Plex-Token) */
  token: templated(text(), "YOUR_PLEX_TOKEN"),
  /** Trigger library scan after copy operations (default: false) */
  scanAfterCopy: templated(boolean(), false),
  /** Library name to scan (e.g., "Music"). If not set, scans all libraries. */
  libraryName: templated(text(), "Music"),
  /** Scan after each source instead of at end of batch (default: false) */
  scanPerSource: boolean().optional(),
  /** Library path mappings for automatic library detection from destination path */
  libraries: list(plexLibrarySchema).optional(),
  /** Default page size for query pagination */
  pageSize: integerBetween(1, MEDIA_IDENTITY_MAX_PAGE_SIZE).optional(),
  /** Default filters to apply to all queries */
  defaultFilters: plexDefaultFiltersSchema.optional(),
  /** Default settings for playlist operations */
  playlistDefaults: plexPlaylistDefaultsSchema.optional(),
  /** Default settings for rating sync operations */
  syncDefaults: plexSyncDefaultsSchema.optional(),
  /** Cache configuration for API responses */
  cache: plexCacheSchema.optional(),
  /** Enable rating sync during copy operations (default: false) */
  syncRatingsOnCopy: boolean().optional(),
  /** Default settings for sync-on-copy operations */
  syncOnCopyDefaults: plexSyncOnCopyDefaultsSchema.optional(),
  /** Credential-source policy: static token (default) or enrolled JWT */
  auth: plexAuthSchema.optional(),
  /** Allowed library root paths - files outside these paths are filtered out */
  allowedLibraryRoots: list(text()).optional(),
});
