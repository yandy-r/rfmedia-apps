import {
  block,
  boolean,
  expandHome,
  expected,
  integerBetween,
  list,
  nonNegativeInteger,
  positiveInteger,
  report,
  text,
  textList,
} from "./primitives.js";
import { describeType } from "../config-validation.js";
import { templated } from "./template.js";
import * as z from "zod";

/** Defaults for the clean command. */
export const cleanSchema = block({
  /** Skip confirmation prompt */
  force: templated(boolean(), false),
  /** Delete albums with fewer than N audio files */
  minFiles: templated(positiveInteger(), 1),
  /** Patterns to exclude from deletion */
  exclude: templated(textList(), []),
  /** Path to file containing patterns to protect from deletion */
  protect: templated(text(), null),
  /** Move to trash instead of permanent delete */
  useTrash: templated(boolean(), false),
  /** Only delete albums not modified in the past N days */
  olderThan: templated(positiveInteger(), null),
  /**
   * Maximum directory depth to scan for empty directories.
   * - `undefined` means use default depth of 2 (backward-compatible Artist/Album scan)
   * - `0` means unlimited recursive depth
   * - Any positive integer N means scan up to N levels deep
   */
  depth: templated(nonNegativeInteger(), null),
});

/** Options applied to all commands. */
export const globalSchema = block({
  /** Enable verbose debug output */
  debug: templated(boolean(), false),
});

/** Undo/history tracking: how operation history is recorded for later undo. */
export const undoSchema = block({
  /** Enable operation history logging (default: true) */
  enabled: templated(boolean(), true),
  /** History retention in days (default: 30) */
  retentionDays: templated(positiveInteger(), 30),
  /** Maximum history size in MB (default: 100) */
  maxSizeMB: templated(positiveInteger(), 100),
  /** Path to SQLite database (defaults to tracking.database) */
  database: text().optional(),
});

/** Tracking database. */
export const trackingSchema = block({
  /** Path to SQLite database file (default: ~/.rfmedia/tracking.db) */
  database: templated(text(), null),
});

/** Large enough to be useful, small enough to keep long lists responsive. */
const pageSize = () => integerBetween(5, 100);

/** Pagination for the ink-based selection UI. Omitted sizes take their default. */
export const interactiveSchema = block({
  /** Number of artists/sources visible in the selection menu (default: 20) */
  artistPageSize: pageSize().default(20),
  /** Number of albums visible in the selection menu (default: 20) */
  albumPageSize: pageSize().default(20),
  /** Number of tracks visible in the selection menu (default: 25) */
  trackPageSize: pageSize().default(25),
});

/** `true` to run on the hook, or custom arguments for it. */
const commandHook = () =>
  z
    .union([z.boolean(), z.string()], {
      error: expected(
        (path, input) => `Expected boolean or string for ${path}, got ${describeType(input)}`,
      ),
    })
    .optional();

/**
 * An external command plugin. Integrates tools like beets or MusicBrainz Picard
 * without writing code.
 */
export const commandPluginSchema = block({
  /** Unique name for this command plugin */
  name: text(),
  /** Command to execute */
  command: text(),
  /** Arguments (supports {sourcePath}, {destPath}, {metadata} placeholders) */
  args: textList().optional(),
  /** Timeout in milliseconds (default: 60000) */
  timeout: positiveInteger().optional(),
  /** Which hooks to run this command on */
  hooks: block({ afterCopy: commandHook(), afterBatch: commandHook() }).superRefine(
    (hooks, ctx) => {
      if (hooks.afterCopy === undefined && hooks.afterBatch === undefined) {
        report(
          ctx,
          [],
          (path) => `At least one hook must be enabled in ${path} (afterCopy or afterBatch)`,
        );
      }
    },
  ),
});

/** Plugin loading, directories, and external command integrations. */
export const pluginsSchema = block({
  /** Enable/disable the entire plugin system (default: true) */
  enabled: boolean().optional(),
  /** Plugin search directory (default: ~/.rfmedia/plugins/) */
  directory: text().transform(expandHome).optional(),
  /** Additional plugin directories to search */
  additionalDirectories: textList()
    .transform((directories) => directories.map(expandHome))
    .optional(),
  /** Plugins to disable by name */
  disabled: textList().optional(),
  /** External command plugin configurations */
  commands: list(commandPluginSchema).optional(),
});
