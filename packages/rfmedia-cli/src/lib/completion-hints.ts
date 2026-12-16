/**
 * Completion values the rfmedia command tree cannot describe.
 *
 * Most candidates come from Commander `.choices()`. These are the rest: names read from
 * configuration at completion time, and enums a command validates itself. Every key is
 * checked against the live tree, so a renamed flag fails generation instead of silently
 * losing its values.
 */

import { OUTPUT_FORMATS } from "@rfmedia/common";
import type { ValueHints, ValueSpec } from "@rfmedia/common/completion";

import { LIDARR_AUDIT_CHECK_IDS } from "../types/lidarr-audit.js";
import { POLICY_FAIL_ON_LEVELS, POLICY_RULE_IDS } from "../types/lidarr-policy.js";
import { POLICY_PLAN_MODES } from "../types/lidarr-policy-plan.js";
import { SYNC_RATINGS_DECISIONS, SYNC_RATINGS_MODES } from "../types/lidarr-sync-ratings.js";
import { SUPPORTED_SHELLS } from "../types/completion.js";
import { LIDARR_ALBUM_TYPE_SELECTORS } from "./lidarr/album-types.js";
import { BUILTIN_LIDARR_PRESET_PACKS } from "./lidarr/profile-presets.js";

/** Half-star steps from 1 to 5. Any decimal in the range is accepted; these are suggestions. */
const STARS: ValueSpec = { words: Array.from({ length: 9 }, (_, step) => String(1 + step / 2)) };

/** Smart filters for local files (`config.filters`). */
const FILTER_NAMES: ValueSpec = { command: "rfmedia filter list --names" };

/** Plex library filters (`config.plexFilters`), a separate namespace. */
const PLEX_FILTER_NAMES: ValueSpec = { command: "rfmedia filter list --plex --names" };

const ALBUM_TYPES: ValueSpec = { words: LIDARR_ALBUM_TYPE_SELECTORS, list: true };

export const COMPLETION_HINTS: ValueHints = {
  // The root option only; subcommands reuse --output for a file path.
  ":--output": { words: OUTPUT_FORMATS },
  "--codec": { words: ["FLAC", "MP3", "AAC", "ALAC"] },

  "--filter": FILTER_NAMES,
  "filter show:<name>": FILTER_NAMES,
  "plex query run:--filter": PLEX_FILTER_NAMES,
  "plex copy query:--filter": PLEX_FILTER_NAMES,
  "plex playlist create:--filter": PLEX_FILTER_NAMES,
  "plex playlist add:--filter": PLEX_FILTER_NAMES,
  "plex collection create:--filter": PLEX_FILTER_NAMES,
  "plex collection add:--filter": PLEX_FILTER_NAMES,

  "--min-stars": STARS,
  "<rating>": STARS,

  "--types": ALBUM_TYPES,
  "--unmonitor-types": ALBUM_TYPES,
  "--check": { words: LIDARR_AUDIT_CHECK_IDS, list: true },
  "--rule": { words: POLICY_RULE_IDS, list: true },
  "--decision": { words: SYNC_RATINGS_DECISIONS, list: true },
  "lidarr policy evaluate:--fail-on": { words: POLICY_FAIL_ON_LEVELS },
  "lidarr policy plan:--mode": { words: POLICY_PLAN_MODES },
  "lidarr sync-ratings:--mode": { words: SYNC_RATINGS_MODES },
  "<pack-ref>": { words: BUILTIN_LIDARR_PRESET_PACKS.map(({ id }) => `builtin:${id}`) },

  "completion:<shell>": { words: SUPPORTED_SHELLS },
  "<source-path>": { path: "directory" },
};
