/**
 * Completion command action for rfapps CLI
 *
 * Generates shell completion scripts for bash, zsh, and fish from the live Commander tree.
 * Service, group, profile and tag names come from the config file.
 */

import {
  logInfo,
  logSuccess,
  logDebug,
  logWarn,
  formatError,
  outputFormattedError,
} from "@rfmedia/common";
import {
  generateCompletionScript,
  type CompletionShell,
  type ValueHints,
  type ValueSpec,
} from "@rfmedia/common/completion";
import type { Command } from "commander";
import { writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../lib/config.js";
import { ConfigValidationError, InvalidArgumentError, ConfigNotFoundError } from "../lib/errors.js";
import { DOCTOR_FAIL_ON_VALUES } from "../lib/doctor/severity.js";
import { HARDEN_RULE_IDS } from "../lib/hardening.js";
import { AUDIT_FAIL_ON_VALUES } from "../lib/security-audit.js";
import { SCANNER_IDS } from "../lib/security-scan-backends.js";
import { SCAN_FAIL_ON_VALUES } from "../lib/security-scan-settings.js";
// Imported by direct module path, never through the tags barrel or the lib barrel:
// the barrels additionally pull in the whole `lib` surface,
// which this action does not need. `tag-index.js` transitively imports the config
// module and `node:fs/promises`, so this module's spec must mock BOTH of those
// completely enough to satisfy those imports — see the mock factories at the top of
// `completion.spec.ts`.
import { assertTagList, assertTagMapping } from "../lib/tags/tag-index.js";
import { compareTags, normalizeTag, tagAncestors } from "../lib/tags/tag-path.js";
import { HISTORY_ACTIONS } from "./history.js";
import { LINT_FAIL_ON_VALUES } from "./lint.js";
import type { RfappsConfig, TagPath } from "../types/index.js";

const SUPPORTED_SHELLS: readonly CompletionShell[] = ["bash", "zsh", "fish"];

interface CompletionOptions {
  shell?: string;
  install?: boolean;
  force?: boolean;
}

/**
 * How `tags.mapping` is attributed in a completion-time diagnostic.
 *
 * The winning config layer path is deliberately not named: `executeCompletion` may call only
 * `loadConfig()`, so the source is described instead and the operator is pointed at
 * `rfapps tag list`, which does name the file.
 */
const TAG_COMPLETION_SOURCE = "the merged rfapps configuration";

/**
 * Origin passed to `normalizeTag` while deriving completion values.
 *
 * Config flavour, matching `buildTagIndex`, so an authored tag is judged legal here by
 * exactly the rule the selector will apply.
 */
const TAG_COMPLETION_ORIGIN = {
  kind: "config",
  source: TAG_COMPLETION_SOURCE,
  field: "tags.mapping",
} as const;

/**
 * Tag values for the `--tag` completion of every shell.
 *
 * Derived from the **values** of `config.tags.mapping`, never its keys: the mapping
 * is service-keyed, so `Object.keys` would offer service names as tag completions.
 * The values are then ancestor-closed — a service declared `media/streaming` also
 * makes `media` selectable — sorted hierarchically, and deduped, so the completion
 * offers exactly the set `--tag` can match.
 *
 * **Never throws.** `executeCompletion` runs from shell startup (`eval "$(rfapps completion
 * zsh)"`), where an unhandled error breaks every new shell, so a malformed taxonomy degrades
 * the completion instead of the shell. The warning goes to stderr via `logWarn`, so it can
 * never corrupt the script on stdout.
 *
 * Legality is decided by `assertTagMapping` and `assertTagList` from `lib/tags/tag-index.ts` —
 * the **same** two guards `buildTagIndex` applies — rather than by a private mirror of them
 * here. A second copy is precisely how the container check came to exist on the selector
 * surface and not on this one: `Object.entries(42)` is `[]`, so a `mapping: 42` used to yield
 * an empty taxonomy in total silence here while `rfapps tag list` hard-errored on the very
 * same file. Both guards throw `ConfigValidationError`, whose `reason` is renderable, so this
 * caller consumes them inside the `try` it already had and degrades instead of throwing.
 *
 * The degrade is deliberately **all-or-nothing**: `buildTagIndex` rejects the whole
 * `tags.mapping` when any entry is malformed, so with one bad entry *no* tag is usable and
 * emitting the entries that happen to parse would advertise values `rfapps tag list` and
 * `rfapps stop --tag …` hard-error on. Completion offers tags only when the entire taxonomy
 * would build — the two surfaces never contradict each other about what is legal.
 *
 * @param config - The loaded configuration
 * @returns Canonical tag paths, empty when nothing is tagged or the taxonomy is malformed
 */
function deriveTagValues(config: RfappsConfig): TagPath[] {
  const closure = new Set<TagPath>();

  try {
    // Container first: an absent/null `tags.mapping` normalizes to `{}` (a project that has
    // not adopted tags), and any other non-mapping shape is rejected before anything reads
    // keys off it.
    const mapping = assertTagMapping(config.tags?.mapping, TAG_COMPLETION_SOURCE);

    for (const [service, authoredTags] of Object.entries(mapping)) {
      for (const authored of assertTagList(authoredTags, service, TAG_COMPLETION_SOURCE)) {
        for (const ancestor of tagAncestors(normalizeTag(authored, TAG_COMPLETION_ORIGIN))) {
          closure.add(ancestor);
        }
      }
    }
  } catch (error) {
    const reason = describeTagFailure(error);
    logWarn(
      `Omitting --tag completion values: 'tags.mapping' is malformed (${reason}). ` +
        `Run 'rfapps tag list' for the full error and the config file it comes from.`,
    );
    return [];
  }

  return [...closure].sort(compareTags);
}

/**
 * Renders a tag guard failure as one clause for the completion warning.
 *
 * `ConfigValidationError.message` is prefixed with "Invalid configuration: ", which reads as
 * noise once it is nested inside a sentence that already says the mapping is malformed, so the
 * bare `reason` is used for that class and `message` for anything else.
 */
function describeTagFailure(error: unknown): string {
  if (error instanceof ConfigValidationError) {
    return error.reason;
  }

  return error instanceof Error ? error.message : String(error);
}

/**
 * Completion values the command tree cannot describe: names read from the configuration
 * and enums an action validates itself instead of through Commander `.choices()`.
 *
 * Every key is checked against the live tree, so a renamed flag fails generation instead
 * of silently losing its values.
 */
function completionHints(config: RfappsConfig): ValueHints {
  const services: ValueSpec = {
    words: Object.keys(config.profiles.mapping),
    // Covers services added after the script was generated. `--no-interpolate` lists names
    // without resolving variables; plain `config --services` fails when one is unset or
    // still an op:// reference.
    command: "timeout 0.5s docker compose config --no-interpolate --services",
  };
  const shells: ValueSpec = { words: SUPPORTED_SHELLS };

  return {
    "--service": services,
    "--services": { ...services, list: true },
    "--group": { words: Object.keys(config.groups) },
    "--profile": { words: config.profiles.validProfiles },
    "--tag": { words: deriveTagValues(config), list: true },
    "--rule": { words: HARDEN_RULE_IDS, list: true },
    "--scanner": { words: SCANNER_IDS },
    "--scan-fail-on": { words: SCAN_FAIL_ON_VALUES },
    "lint:--fail-on": { words: LINT_FAIL_ON_VALUES },
    "audit:--fail-on": { words: AUDIT_FAIL_ON_VALUES },
    "doctor:--fail-on": { words: DOCTOR_FAIL_ON_VALUES },
    "--action": { words: HISTORY_ACTIONS },
    "--shell": shells,
    "completion:<shell>": shells,
  };
}

/**
 * Detect current shell
 */
function detectShell(): CompletionShell | undefined {
  const shell = process.env["SHELL"] ?? "";
  if (shell.includes("bash")) return "bash";
  if (shell.includes("zsh")) return "zsh";
  if (shell.includes("fish")) return "fish";
  return undefined;
}

/**
 * Get installation path for shell
 */
function getInstallPath(shell: CompletionShell): string {
  const home = homedir();
  switch (shell) {
    case "bash":
      return join(home, ".bash_completion.d", "rfapps");
    case "zsh":
      return join(home, ".zfunc", "_rfapps");
    case "fish":
      return join(home, ".config", "fish", "completions", "rfapps.fish");
  }
}

/**
 * Execute the completion command
 *
 * @param program - The root command whose tree the script is generated from
 */
export async function executeCompletion(
  shell: string | undefined,
  options: CompletionOptions,
  program: Command,
): Promise<void> {
  const targetShell = (shell ?? options.shell ?? detectShell()) as CompletionShell | undefined;

  if (targetShell === undefined) {
    throw new InvalidArgumentError(
      "shell",
      "unknown",
      "Could not detect shell. Please specify with --shell or as an argument",
      [...SUPPORTED_SHELLS],
    );
  }

  if (!SUPPORTED_SHELLS.includes(targetShell)) {
    throw new InvalidArgumentError("shell", targetShell, "Unsupported shell", [
      ...SUPPORTED_SHELLS,
    ]);
  }

  // Load configuration to get profiles and groups
  let config: RfappsConfig;
  try {
    config = await loadConfig();
    logDebug(
      `Loaded config with ${config.profiles.validProfiles.length} profiles and ${Object.keys(config.groups).length} groups`,
    );
  } catch (error) {
    // Re-throw typed errors (e.g., ConfigNotFoundError) to propagate to handleCliError
    if (error instanceof ConfigNotFoundError) {
      throw error;
    }
    const errorObj = error instanceof Error ? error : new Error(String(error));
    const formatted = formatError(errorObj);
    outputFormattedError(formatted);
    process.exitCode = 1;
    return;
  }

  const script = generateCompletionScript(targetShell, program, completionHints(config));

  // Install if requested
  if (options.install) {
    const installPath = getInstallPath(targetShell);
    const installDir = join(installPath, "..");

    try {
      await mkdir(installDir, { recursive: true });
      await writeFile(installPath, script, "utf-8");
      logSuccess(`Installed ${targetShell} completion to ${installPath}`);

      switch (targetShell) {
        case "bash":
          logInfo("Add to ~/.bashrc: source ~/.bash_completion.d/rfapps");
          break;
        case "zsh":
          logInfo("Add to ~/.zshrc: fpath=(~/.zfunc $fpath); autoload -Uz compinit && compinit");
          break;
        case "fish":
          logInfo("Completions will be automatically loaded by fish");
          break;
      }
    } catch (error) {
      const errorObj = error instanceof Error ? error : new Error(String(error));
      const formatted = formatError(errorObj);
      outputFormattedError(formatted);
      process.exitCode = 1;
      return;
    }
  } else {
    // Output to stdout
    console.log(script);
  }
}
