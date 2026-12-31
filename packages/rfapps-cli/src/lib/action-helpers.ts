/**
 * Shared action helpers for rfapps CLI
 *
 * Contains utility functions extracted from deploy and rebuild actions
 * to reduce duplication and simplify parallel execution integration.
 */

import { logDebug } from "@rfmedia/common";
import { sleep } from "@rfmedia/common/utils";

import type { EnvToolExecConfig, Profile, RfappsConfig } from "../types/index.js";

import { applyCliOverrides, loadConfig } from "./config.js";
import type { ContainerInspect, DockerExecOptions } from "./docker.js";
import { inspectContainers } from "./docker.js";
import { ProfileNotFoundError } from "./errors.js";
import { resolveServicesWithInteractive } from "./interactive-selection.js";
import { isValidProfile } from "./services.js";

/**
 * Inspect containers with retry logic and exponential backoff.
 *
 * Containers may not be immediately available for inspection after startup.
 * This function retries inspection with increasing delays to handle slow
 * container initialization.
 *
 * @param services - Service names to inspect
 * @param maxRetries - Maximum number of retry attempts (default: 3)
 * @param delayMs - Base delay between retries in milliseconds (default: 1000)
 * @param options - Docker execution options
 * @returns Map of container name to image tag
 */
export async function inspectContainersWithRetry(
  services: string[],
  maxRetries = 3,
  delayMs = 1000,
  options: DockerExecOptions = {},
): Promise<Map<string, string>> {
  const serviceImageMap = new Map<string, string>();

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const containerInfos: ContainerInspect[] | undefined = await inspectContainers(
      services,
      options,
    );

    if (containerInfos && containerInfos.length > 0) {
      for (const info of containerInfos) {
        const containerName = info.Name.replace(/^\//, "");
        serviceImageMap.set(containerName, info.Config.Image);
      }

      if (serviceImageMap.size === services.length) {
        return serviceImageMap;
      }
    }

    if (attempt < maxRetries) {
      logDebug(`Container inspection attempt ${attempt} incomplete, retrying...`);
      await sleep(delayMs * attempt); // Exponential backoff
    }
  }

  if (serviceImageMap.size < services.length) {
    const missing = services.filter((s) => !serviceImageMap.has(s));
    logDebug(`Could not inspect containers for: ${missing.join(", ")}`);
  }

  return serviceImageMap;
}

/**
 * How {@link resolveActionContext} treats an unrecognized `--profile` value.
 *
 * The actions historically split into two camps, and the split is preserved
 * on purpose rather than unified:
 *
 * - `"strict"` (stop, prune, delete): an unknown profile throws
 *   {@link ProfileNotFoundError} before any Docker work happens.
 * - `"lenient"` (pull, drift, plan, rebuild, apply): an unknown profile is
 *   silently dropped, so the config default profile stays in effect.
 *
 * Unifying them would change what an operator's typo does on destructive
 * commands in one direction and on read-only ones in the other, so each
 * caller keeps the behavior its command has always had.
 */
export type ActionProfileMode = "strict" | "lenient";

/**
 * Inputs for {@link resolveActionContext}: the service-targeting fields every
 * resolver-backed action carries, plus the compose/env overrides and the
 * caller's profile mode.
 */
export interface ActionContextRequest {
  /** Target a specific service (`-s`) */
  service?: string;
  /** Target multiple services (`--services`, already split on commas) */
  services?: string[];
  /** Target a service group (`-g`) */
  group?: string;
  /** Narrow the target set by tag pattern (`--tag`, one entry per flag) */
  tag?: string[];
  /** Explicit `-p/--profile` from the CLI; absent means no profile targeting */
  profile?: string;
  /** True when `--no-sidecars` was given */
  noSidecars?: boolean;
  /** Auto-confirm flag (`--yes`) - skips interactive selection */
  yes?: boolean;
  /** Compose file override (`--compose`) */
  composePath?: string;
  /** Environment file override (`--env-file`) */
  envFile?: string;
  /** Secrets-injection execution config for Docker calls during resolution */
  envTool: EnvToolExecConfig | undefined;
  /** Whether an unknown profile throws or is silently dropped */
  profileMode: ActionProfileMode;
  /**
   * Whether to resolve target services interactively (default: true).
   * Actions that take their targets from elsewhere (a saved plan, a single
   * named service) pass false and read only `config`/`finalConfig`; for
   * them `services`/`profiles` come back empty and are not meaningful.
   */
  resolveServices?: boolean;
}

/**
 * The resolved context every resolver-backed action starts from.
 */
export interface ActionContext {
  /** Configuration as loaded from files, before CLI overrides */
  config: RfappsConfig;
  /** Configuration with compose/env/profile/sidecar CLI overrides applied */
  finalConfig: RfappsConfig;
  /** Resolved service names (empty array means "all services") */
  services: string[];
  /** Auto-detected profiles for the resolved services */
  profiles: Profile[];
}

/**
 * Load config, apply CLI overrides, and resolve target services.
 *
 * This is the preamble the resolver-backed actions used to copy line for
 * line: `loadConfig()` -> profile validation -> `applyCliOverrides()` ->
 * `resolveServicesWithInteractive()`. It returns null exactly when the
 * resolver does (operator cancelled interactive selection, or confirmed
 * with nothing selected), so callers keep their existing
 * `if (context === null) return;` early exit.
 *
 * @param request - Targeting fields, overrides, env tool, and profile mode
 * @returns The resolved context, or null when selection was cancelled
 * @throws {ProfileNotFoundError} In strict mode, for an unknown profile
 */
export async function resolveActionContext(
  request: ActionContextRequest & { resolveServices: false },
): Promise<ActionContext>;
export async function resolveActionContext(
  request: ActionContextRequest,
): Promise<ActionContext | null>;
export async function resolveActionContext(
  request: ActionContextRequest,
): Promise<ActionContext | null> {
  const config = await loadConfig();

  if (
    request.profileMode === "strict" &&
    request.profile !== undefined &&
    !isValidProfile(request.profile, config)
  ) {
    throw new ProfileNotFoundError(request.profile, config.profiles.validProfiles);
  }

  const finalConfig = applyCliOverrides(config, {
    composePath: request.composePath,
    envFile: request.envFile,
    profile:
      request.profileMode === "lenient"
        ? request.profile !== undefined && isValidProfile(request.profile, config)
          ? request.profile
          : undefined
        : request.profile,
    noSidecars: request.noSidecars,
  });

  if (request.resolveServices === false) {
    return { config, finalConfig, services: [], profiles: [] };
  }

  const resolved = await resolveServicesWithInteractive(
    {
      service: request.service,
      services: request.services,
      group: request.group,
      tag: request.tag,
      profile: request.profile,
      noSidecars: request.noSidecars ?? false,
      sidecars: request.noSidecars === true ? false : undefined,
      yes: request.yes,
    },
    finalConfig,
    finalConfig.composePath,
    process.cwd(),
    { envTool: request.envTool },
  );

  if (resolved === null) {
    return null;
  }

  return { config, finalConfig, services: resolved.services, profiles: resolved.profiles };
}
