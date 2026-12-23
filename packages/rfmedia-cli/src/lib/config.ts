/**
 * Configuration file loading and validation for rfmedia CLI.
 *
 * Supports both JSON and YAML formats (.yaml, .yml, .json).
 * YAML files have higher priority than JSON equivalents in each location.
 *
 * Configuration search order (highest priority first):
 * 1. .rfmedia.yaml/.rfmedia.yml/.rfmedia.json in current working directory
 * 2. ~/.config/rfmedia/config.yaml/.yml/.json
 * 3. ~/.rfmedia.yaml/.yml/.json
 */

import { lstat, readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { homedir } from "node:os";
import * as yaml from "js-yaml";
import {
  hasUnresolvedTemplates,
  injectSecrets,
  warnUnresolvedTemplates,
  validateConfigSize,
  SecretsInjectionError,
} from "@rfmedia/common";
import { logDebug, logWarn } from "./logger.js";
import { pathExists } from "./filesystem.js";
import { getConfigCache, isConfigCacheValid, updateConfigCache } from "./loaded-config.js";
import { ConfigError } from "./config-validation.js";
import { interactiveSchema } from "./config-schema/general.js";
import { configSchema } from "./config-schema/index.js";
import { expandPath, toConfigError } from "./config-schema/primitives.js";
import { buildTemplate } from "./config-schema/template.js";

export { clearConfigCache } from "./loaded-config.js";

import type {
  ConfigFile,
  ConfigLoadResult,
  InteractiveConfig,
  PlexFiltersConfigOptions,
} from "../types/index.js";
import { getDefaultDatabasePath } from "./db.js";

/**
 * Default proactive refresh margin in seconds for an enrolled Plex credential.
 *
 * Applied at the consumption site, never written back into the validated config
 * — the same convention as `lidarr.resilience.retryBackoffCapMs`. Exported so
 * the adapter resolver and the config validator share one source of truth.
 */
export const PLEX_AUTH_DEFAULT_REFRESH_MARGIN_SECONDS = 300;

/** Default page sizes for the ink-based selection UI. */
const DEFAULT_INTERACTIVE_CONFIG: InteractiveConfig = interactiveSchema.parse({});

/**
 * Field names that contain sensitive information and should be redacted in logs.
 *
 * Matching is substring-based (see {@link isSensitiveFieldName}), so entries must
 * be specific enough not to capture unrelated keys. Deliberately excluded:
 * a bare `"pin"` (matches `mapping`, `pinned`, `spinner`, `shipping`) and a bare
 * `"key"` (matches `keyword`) — hence `"pincode"` and `"privatekey"`.
 */
const SENSITIVE_FIELD_NAMES = [
  "token",
  "password",
  "apiKey",
  "api_key",
  "api-key",
  "secret",
  "plexToken",
  "privatekey",
  "jwt",
  "nonce",
  "pincode",
  "credential",
  "devicejwt",
] as const;

function isSensitiveFieldName(key: string): boolean {
  const lowerKey = key.toLowerCase();
  return SENSITIVE_FIELD_NAMES.some(
    (sensitiveKey) =>
      lowerKey === sensitiveKey.toLowerCase() || lowerKey.includes(sensitiveKey.toLowerCase()),
  );
}

/**
 * Recursively redacts sensitive fields from an object for safe logging.
 * Replaces values of fields matching SENSITIVE_FIELD_NAMES with "[REDACTED]".
 *
 * @param value - The value to redact (can be any type)
 * @returns A new object with sensitive fields redacted, or the original value if not an object
 */
function redactSensitiveFields(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item));
  }

  if (typeof value === "object") {
    const redacted: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveFieldName(key) && typeof val === "string") {
        redacted[key] = "[REDACTED]";
      } else {
        redacted[key] = redactSensitiveFields(val);
      }
    }
    return redacted;
  }

  return value;
}

/**
 * Returns configuration search paths in priority order.
 *
 * Search order (first match wins):
 *   1. CWD: .rfmedia.{yaml,yml,json}
 *   2. XDG: ~/.config/rfmedia/config.{yaml,yml,json}
 *   3. Home directory-based: ~/.rfmedia/config.{yaml,yml,json}
 *   4. Home dotfiles: ~/.rfmedia.{yaml,yml,json}
 *
 * YAML files (.yaml, .yml) have higher priority than JSON equivalents
 * within each location.
 *
 * @returns Array of paths to search, highest priority first
 */
export function getConfigSearchPaths(): string[] {
  const home = homedir();
  return [
    // Current working directory (YAML variants first, then JSON)
    join(process.cwd(), ".rfmedia.yaml"),
    join(process.cwd(), ".rfmedia.yml"),
    join(process.cwd(), ".rfmedia.json"),
    // XDG config directory (YAML variants first, then JSON)
    join(home, ".config", "rfmedia", "config.yaml"),
    join(home, ".config", "rfmedia", "config.yml"),
    join(home, ".config", "rfmedia", "config.json"),
    // Home directory-based (~/.rfmedia/) - common convention for app directories
    join(home, ".rfmedia", "config.yaml"),
    join(home, ".rfmedia", "config.yml"),
    join(home, ".rfmedia", "config.json"),
    // Home dotfiles (YAML variants first, then JSON)
    join(home, ".rfmedia.yaml"),
    join(home, ".rfmedia.yml"),
    join(home, ".rfmedia.json"),
  ];
}

/**
 * Returns the default path for creating a new config file.
 *
 * @param global - If true, return global config path; otherwise, CWD path
 * @returns Path for the config file
 */
export function getDefaultConfigPath(global: boolean): string {
  if (global) {
    return join(homedir(), ".rfmedia.yaml");
  }
  return join(process.cwd(), ".rfmedia.yaml");
}

/**
 * Validates a raw config object and returns a typed ConfigFile.
 *
 * @param raw - Raw parsed JSON object
 * @param configPath - Path to the config file (for error messages)
 * @returns Validated ConfigFile
 * @throws ConfigError if validation fails
 */
export function validateConfig(raw: unknown, configPath: string): ConfigFile {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    throw toConfigError(result.error, configPath);
  }
  return result.data;
}

/**
 * Resolve only the provider origins needed to identify cached reconciliation evidence.
 *
 * This runs after parsing so unresolved credential templates remain inert strings.
 */
function resolveOfflineReconcileOrigins(raw: unknown, configPath: string): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return raw;
  }

  const root = raw as Record<string, unknown>;
  for (const [sectionName, fieldName] of [
    ["plex", "url"],
    ["lidarr", "baseUrl"],
  ] as const) {
    const section = root[sectionName];
    if (typeof section !== "object" || section === null || Array.isArray(section)) {
      continue;
    }

    const fieldValue = (section as Record<string, unknown>)[fieldName];
    if (typeof fieldValue === "string") {
      try {
        (section as Record<string, unknown>)[fieldName] = injectSecrets(fieldValue, { configPath });
      } catch (error) {
        if (!(error instanceof SecretsInjectionError)) {
          throw error;
        }
        // Omit an unavailable configured origin so validation succeeds and an explicit CLI
        // origin can override it without discarding unrelated offline configuration.
        delete (section as Record<string, unknown>)[fieldName];
      }
    }
  }

  return raw;
}

/**
 * Loads configuration from the first valid config file found.
 *
 * Supports both JSON and YAML formats. YAML files (.yaml, .yml) have higher
 * priority than JSON equivalents in each search location.
 *
 * Searches paths in priority order:
 * 1. CWD (.rfmedia.yaml, .rfmedia.yml, .rfmedia.json)
 * 2. ~/.config/rfmedia/ (config.yaml, config.yml, config.json)
 * 3. Home directory (.rfmedia.yaml, .rfmedia.yml, .rfmedia.json)
 *
 * Returns an empty config if no valid config is found.
 * Logs warnings for invalid JSON/YAML or validation errors and continues searching.
 *
 * @param options - Controls secret expansion and whether the first existing file is authoritative.
 * @returns ConfigLoadResult with the loaded config and metadata
 */
export async function loadConfig(
  options: Readonly<{ resolveSecrets?: boolean; failOnInvalid?: boolean }> = {},
): Promise<ConfigLoadResult> {
  const resolveSecrets = options.resolveSecrets !== false;
  const failOnInvalid = options.failOnInvalid === true;

  // Strict callers always inspect the authoritative file. They neither consume
  // nor populate the permissive cache, so fallback behavior cannot erase a veto.
  if (resolveSecrets && !failOnInvalid && (await isConfigCacheValid())) {
    const cached = getConfigCache();
    if (cached) {
      return {
        config: cached.result.config,
        loadedFrom: cached.result.loadedFrom,
        searchedPaths: [...cached.result.searchedPaths],
      };
    }
  }

  const searchPaths = getConfigSearchPaths();

  for (const configPath of searchPaths) {
    // Permissive discovery preserves the historical fallback behavior. Strict
    // callers read candidates directly so only ENOENT can mean "not present".
    if (!failOnInvalid && !(await pathExists(configPath))) {
      logDebug(`Config not found: ${configPath}`);
      continue;
    }

    try {
      const content = await readFile(configPath, "utf-8");

      // Validate config file size before processing
      validateConfigSize(content, configPath);

      // Offline origin-only consumers deliberately preserve template strings so
      // provider credential outages cannot block access to cached evidence.
      const processedContent = resolveSecrets ? injectSecrets(content, { configPath }) : content;

      // Warn about any unresolved or malformed templates
      if (resolveSecrets) {
        if (failOnInvalid && hasUnresolvedTemplates(processedContent)) {
          throw new ConfigError(
            `Unresolved or malformed template in config file: ${configPath}`,
            configPath,
          );
        }
        warnUnresolvedTemplates(processedContent, configPath);
      }

      let raw: unknown;
      const ext = extname(configPath).toLowerCase();
      const format = ext === ".yaml" || ext === ".yml" ? "YAML" : "JSON";
      try {
        if (ext === ".yaml" || ext === ".yml") {
          raw = yaml.load(processedContent, { schema: yaml.CORE_SCHEMA });
        } else {
          raw = JSON.parse(processedContent);
        }
      } catch {
        if (failOnInvalid) {
          throw new ConfigError(`Invalid ${format} in config file: ${configPath}`, configPath);
        }
        logWarn(`Invalid ${format} in config file: ${configPath}`);
        continue;
      }

      if (!resolveSecrets) {
        raw = resolveOfflineReconcileOrigins(raw, configPath);
      }

      const config = validateConfig(raw, configPath);
      logDebug(`Loaded config from: ${configPath}`);

      const result: ConfigLoadResult = {
        config,
        loadedFrom: configPath,
        searchedPaths: searchPaths,
      };

      if (resolveSecrets && !failOnInvalid) {
        await updateConfigCache(result, configPath);
      }

      return result;
    } catch (err) {
      // Re-throw SecretsInjectionError to halt execution immediately
      if (err instanceof SecretsInjectionError) {
        throw err;
      }
      if (failOnInvalid) {
        if (typeof err === "object" && err !== null && "code" in err && err.code === "ENOENT") {
          try {
            await lstat(configPath);
          } catch (inspectionError) {
            if (
              typeof inspectionError === "object" &&
              inspectionError !== null &&
              "code" in inspectionError &&
              inspectionError.code === "ENOENT"
            ) {
              logDebug(`Config not found: ${configPath}`);
              continue;
            }
            throw new ConfigError(
              `Unable to inspect config file: ${configPath}`,
              configPath,
              undefined,
              { cause: inspectionError },
            );
          }
        }
        if (err instanceof ConfigError) {
          throw err;
        }
        throw new ConfigError(`Unable to read config file: ${configPath}`, configPath, undefined, {
          cause: err,
        });
      }
      if (err instanceof ConfigError) {
        logWarn(`Config validation error in ${err.configPath}: ${err.message}`);
        continue;
      }
      // For unexpected errors, log and continue
      logWarn(`Error reading config file ${configPath}: ${(err as Error).message}`);
      continue;
    }
  }

  logDebug("No config file found, using defaults");
  return {
    config: {},
    searchedPaths: searchPaths,
  };
}

/**
 * Builds a configuration template object from the starting values in the config schema.
 *
 * Options that require user-specific values are set to null to indicate they exist
 * but need user configuration. Users can replace with actual values or remove if not needed.
 *
 * @returns ConfigFile template object
 */
export function buildConfigTemplate(): ConfigFile {
  return buildTemplate(configSchema) as ConfigFile;
}

const INIT_FILTER_EXAMPLES_COMMENT_HEADER = "# --- rfmedia init filter examples (commented) ---";
const INIT_FILTER_EXAMPLES_COMMENT_FOOTER = "# --- end rfmedia init filter examples ---";

const INIT_PLEX_FILTER_EXAMPLE: PlexFiltersConfigOptions = {
  "example-high-rated": {
    match: "all",
    library: "Music",
    type: "track",
    rules: [
      {
        type: "rule",
        field: "trackRating",
        operator: ">=",
        value: 4,
      },
    ],
  },
};

function hasOwnKey(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** True if value is a non-null plain object (not array). Used to avoid preserving null filter sections on merge. */
function isValidFilterSectionValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function buildCommentedFilterExamples(template: ConfigFile): string {
  const examples: Record<string, unknown> = {};
  if (template.filters !== undefined) {
    examples["filters"] = template.filters;
  }
  examples["plexFilters"] = INIT_PLEX_FILTER_EXAMPLE;

  const exampleYaml = yaml.dump(examples, {
    indent: 2,
    lineWidth: -1, // Don't wrap lines
    quoteStyle: "double",
    forceQuotes: false,
    skipInvalid: true,
    noRefs: true,
  });

  const commentedYaml = exampleYaml
    .trimEnd()
    .split("\n")
    .map((line) => (line.length > 0 ? `# ${line}` : "#"))
    .join("\n");

  return (
    `${INIT_FILTER_EXAMPLES_COMMENT_HEADER}\n` +
    "# Uncomment and adapt these examples if you want starter filters.\n" +
    `${commentedYaml}\n` +
    `${INIT_FILTER_EXAMPLES_COMMENT_FOOTER}\n`
  );
}

function appendCommentedFilterExamples(outputYaml: string, template: ConfigFile): string {
  if (outputYaml.includes(INIT_FILTER_EXAMPLES_COMMENT_HEADER)) {
    return outputYaml.endsWith("\n") ? outputYaml : `${outputYaml}\n`;
  }

  const separator = outputYaml.endsWith("\n") ? "\n" : "\n\n";
  return `${outputYaml}${separator}${buildCommentedFilterExamples(template)}`;
}

/**
 * Deep merges two objects, with existing values taking precedence over template values.
 * This allows new properties from the template to be added while preserving user's existing values.
 *
 * @param existingObj - Existing object (values take precedence)
 * @param templateObj - Template object (provides new properties)
 * @param sectionName - Optional section name for debug logging
 * @returns Merged object
 */
function deepMergeObjects<T>(
  existingObj: T | undefined,
  templateObj: T | undefined,
  sectionName?: string,
): T | undefined {
  if (templateObj === undefined) {
    return existingObj;
  }
  if (existingObj === undefined) {
    return templateObj;
  }

  // Start with template values, then overlay existing values
  const merged = { ...templateObj };

  for (const key of Object.keys(existingObj as object)) {
    const existingValue = (existingObj as Record<string, unknown>)[key];
    const templateValue = (templateObj as Record<string, unknown>)[key];

    if (
      existingValue !== null &&
      typeof existingValue === "object" &&
      !Array.isArray(existingValue) &&
      templateValue !== null &&
      typeof templateValue === "object" &&
      !Array.isArray(templateValue)
    ) {
      (merged as Record<string, unknown>)[key] = deepMergeObjects(
        existingValue as Record<string, unknown>,
        templateValue as Record<string, unknown>,
        sectionName ? `${sectionName}.${key}` : key,
      );
    } else {
      // Existing value takes precedence
      const logKey = sectionName ? `${sectionName}.${key}` : key;
      if (existingValue !== templateValue) {
        const safeExistingValue = isSensitiveFieldName(key)
          ? "[REDACTED]"
          : redactSensitiveFields(existingValue);
        const safeTemplateValue = isSensitiveFieldName(key)
          ? "[REDACTED]"
          : redactSensitiveFields(templateValue);
        logDebug(
          `Config merge: ${logKey} = ${JSON.stringify(safeExistingValue)} (existing) over ${JSON.stringify(safeTemplateValue)} (template)`,
        );
      }
      (merged as Record<string, unknown>)[key] = existingValue;
    }
  }

  return merged;
}

/**
 * Deep merges two config objects, with existing values taking precedence over template values.
 * This allows new properties from the template to be added while preserving user's existing config.
 *
 * @param existing - Existing user configuration
 * @param template - Template configuration with all default values
 * @returns Merged configuration
 */
export function mergeConfigs(existing: ConfigFile, template: ConfigFile): ConfigFile {
  logDebug("Merging config sections...");

  // Merge all top-level keys so unknown/custom sections are preserved.
  const mergedRoot = deepMergeObjects(
    existing as Record<string, unknown>,
    template as Record<string, unknown>,
  ) as Record<string, unknown>;
  const result = mergedRoot as ConfigFile;
  const existingRecord = existing as Record<string, unknown>;

  // Filters section: preserve only when existing value is a valid object (not null/bare key).
  // We don't deep merge filters because that would mix user-defined filters with example filters.
  if (
    hasOwnKey(existingRecord, "filters") &&
    isValidFilterSectionValue(existingRecord["filters"])
  ) {
    result.filters = existingRecord["filters"] as ConfigFile["filters"];
    logDebug("Config merge: preserving existing filters section");
  } else if (template.filters) {
    result.filters = template.filters;
    logDebug("Config merge: using template filters section (user has none or invalid value)");
  }

  // Plex filters section: preserve only when existing value is a valid object (not null/bare key).
  // Avoid deep merge to prevent mixing user-defined filters with template examples.
  if (
    hasOwnKey(existingRecord, "plexFilters") &&
    isValidFilterSectionValue(existingRecord["plexFilters"])
  ) {
    result.plexFilters = existingRecord["plexFilters"] as ConfigFile["plexFilters"];
    logDebug("Config merge: preserving existing plexFilters section");
  } else if (hasOwnKey(existingRecord, "plexFilters")) {
    result.plexFilters = template.plexFilters;
    logDebug(
      "Config merge: existing plexFilters invalid (null/non-object), using template or omitting",
    );
  }

  return result;
}

/**
 * Loads existing config file as raw object without validation.
 * Supports both JSON and YAML formats based on file extension.
 * Used for merging with template.
 *
 * @param path - Path to the config file
 * @returns Parsed config object or null if file doesn't exist or is invalid
 */
export async function loadExistingConfigRaw(path: string): Promise<ConfigFile | null> {
  if (!(await pathExists(path))) {
    return null;
  }

  try {
    const content = await readFile(path, "utf-8");
    const ext = extname(path).toLowerCase();

    let raw: unknown;
    if (ext === ".yaml" || ext === ".yml") {
      raw = yaml.load(content, { schema: yaml.CORE_SCHEMA });
    } else {
      raw = JSON.parse(content);
    }

    // Basic type check - must be an object
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      logWarn(`Existing config is not a valid object: ${path}`);
      return null;
    }

    return raw as ConfigFile;
  } catch (err) {
    const ext = extname(path).toLowerCase();
    const format = ext === ".yaml" || ext === ".yml" ? "YAML" : "JSON";
    logWarn(`Failed to parse existing ${format} config: ${path}`);
    return null;
  }
}

/**
 * Writes a configuration template to the specified path.
 *
 * Supports both JSON and YAML output formats. The format is determined by the
 * file extension (.yaml/.yml for YAML, .json for JSON). YAML is the preferred
 * format for new configurations.
 *
 * @param path - Path to write the config file
 * @param force - If true, overwrite existing file
 * @param merge - If true, merge template with existing config (default: true)
 * @throws Error if file exists and force is false (and merge is false)
 */
export async function writeConfigTemplate(
  path: string,
  force: boolean,
  merge: boolean = true,
): Promise<{ merged: boolean }> {
  const fileExists = await pathExists(path);

  if (fileExists) {
    if (!force && !merge) {
      throw new Error(`Config file already exists: ${path}. Use --force to overwrite.`);
    }
  }

  const parentDir = dirname(path);
  await mkdir(parentDir, { recursive: true });

  const templateConfig = buildConfigTemplate();

  let outputConfig: ConfigFile;
  let wasMerged = false;
  let hasExistingFilterSections = false;

  if (merge && fileExists) {
    const existingConfig = await loadExistingConfigRaw(path);
    if (existingConfig) {
      hasExistingFilterSections =
        hasOwnKey(existingConfig as object, "filters") ||
        hasOwnKey(existingConfig as object, "plexFilters");
      logDebug(`Existing config loaded from: ${path}`);
      logDebug(`Existing config sections: ${Object.keys(existingConfig).join(", ")}`);
      outputConfig = mergeConfigs(existingConfig, templateConfig);
      wasMerged = true;
      logDebug(`Merged existing config with template: ${path}`);
    } else {
      // Existing config couldn't be loaded, use template
      outputConfig = templateConfig;
      logDebug(`Could not load existing config, using template: ${path}`);
    }
  } else {
    outputConfig = templateConfig;
    if (fileExists) {
      logDebug(`Overwriting existing config (merge disabled): ${path}`);
    }
  }

  const ext = extname(path).toLowerCase();
  const isYaml = ext === ".yaml" || ext === ".yml";

  let output = isYaml
    ? yaml.dump(outputConfig, {
        indent: 2,
        lineWidth: -1, // Don't wrap lines
        quoteStyle: "double",
        forceQuotes: false,
        skipInvalid: true,
        noRefs: true,
      })
    : JSON.stringify(outputConfig, null, 2) + "\n";

  // Preserve user filter sections and provide commented examples for YAML configs.
  if (isYaml && merge && wasMerged && hasExistingFilterSections) {
    output = appendCommentedFilterExamples(output, templateConfig);
  }

  await writeFile(path, output, "utf-8");

  return { merged: wasMerged };
}

/**
 * Resolves the undo database path from configuration.
 *
 * Priority order:
 * 1. undo.database from config
 * 2. tracking.database from config
 * 3. Default path via getDefaultDatabasePath() which searches:
 *    - ~/.config/rfmedia/tracking.db (XDG standard)
 *    - ~/.rfmedia/tracking.db (legacy location)
 *
 * @param config - Configuration file
 * @returns Resolved absolute database path
 */
export function resolveUndoDatabasePath(config: ConfigFile): string {
  // Priority 1: undo.database
  if (config.undo?.database) {
    return expandPath(config.undo.database);
  }

  // Priority 2: tracking.database (share database)
  if (config.tracking?.database) {
    return expandPath(config.tracking.database);
  }

  // Priority 3: Default path from db module (searches XDG then legacy)
  return getDefaultDatabasePath();
}

/**
 * Gets allowed library roots from config or environment variable.
 *
 * Environment variable `RFMEDIA_PLEX_LIBRARY_ROOTS` takes precedence over config.
 * The environment variable should be a comma-separated list of paths.
 *
 * @param config - Configuration file (can be null)
 * @returns Array of allowed library root paths (empty means no filtering)
 */
export function getAllowedLibraryRoots(config: ConfigFile | null): string[] {
  // Check env first (takes precedence)
  const envRoots = process.env["RFMEDIA_PLEX_LIBRARY_ROOTS"];
  if (envRoots) {
    const roots = envRoots
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    logDebug(`Using allowedLibraryRoots from env: ${JSON.stringify(roots)}`);
    return roots;
  }
  const roots = config?.plex?.allowedLibraryRoots ?? [];
  logDebug(`Using allowedLibraryRoots from config: ${JSON.stringify(roots)}`);
  return roots;
}

/**
 * Gets interactive configuration from loaded config, merging with defaults.
 * Always returns a complete InteractiveConfig with all required fields.
 *
 * @param config - Configuration file (can be null or undefined)
 * @returns Complete InteractiveConfig with defaults applied
 */
export function getInteractiveConfig(config: ConfigFile | null | undefined): InteractiveConfig {
  if (!config?.interactive) {
    return { ...DEFAULT_INTERACTIVE_CONFIG };
  }

  return {
    artistPageSize: config.interactive.artistPageSize ?? DEFAULT_INTERACTIVE_CONFIG.artistPageSize,
    albumPageSize: config.interactive.albumPageSize ?? DEFAULT_INTERACTIVE_CONFIG.albumPageSize,
    trackPageSize: config.interactive.trackPageSize ?? DEFAULT_INTERACTIVE_CONFIG.trackPageSize,
  };
}
