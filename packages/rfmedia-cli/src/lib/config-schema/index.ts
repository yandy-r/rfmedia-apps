/**
 * The config file schema: the single definition of every setting, its limits,
 * its TypeScript type (see `types/config.ts`), and its `rfmedia init` starting value.
 */

import * as z from "zod";
import { copySchema } from "./copy.js";
import { filtersSchema, mediaFiltersSchema } from "./filters.js";
import {
  cleanSchema,
  globalSchema,
  interactiveSchema,
  pluginsSchema,
  trackingSchema,
  undoSchema,
} from "./general.js";
import { lidarrSchema } from "./lidarr.js";
import { plexSchema } from "./plex.js";
import { discoverySchema, policySchema } from "./policy.js";
import { templated } from "./template.js";

/**
 * Root configuration file structure.
 * Each command can have its own section with default options.
 */
export const configSchema = z.object(
  {
    /** Copy command default options */
    copy: copySchema.optional(),
    /** Clean command default options */
    clean: cleanSchema.optional(),
    /** Global options applied to all commands */
    global: globalSchema.optional(),
    /** Plex Media Server integration options */
    plex: plexSchema.optional(),
    /** Lidarr music-management integration options */
    lidarr: lidarrSchema.optional(),
    /** Independent media discovery provider options */
    discovery: discoverySchema.optional(),
    /** Consumption-driven Lidarr policy engine options */
    policy: policySchema.optional(),
    /** Undo/history tracking options */
    undo: undoSchema.optional(),
    /** Tracking database configuration */
    tracking: trackingSchema.optional(),
    /** Smart filter definitions for named filters */
    filters: templated(filtersSchema, {
      liked: {
        match: "all",
        rules: [{ type: "rule", field: "rating", operator: ">=", value: 3.0 }],
      },
    }),
    /** Named Plex filter definitions for library queries */
    plexFilters: mediaFiltersSchema.optional(),
    /** Interactive selection UI configuration */
    interactive: interactiveSchema.optional(),
    /** Plugin system configuration. A bare `plugins:` key counts as absent. */
    plugins: pluginsSchema
      .nullish()
      .transform((plugins) => plugins ?? undefined)
      .optional(),
  },
  { error: "Config must be a JSON object" },
);
