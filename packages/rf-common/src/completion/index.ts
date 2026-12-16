/**
 * Shell completion scripts generated from a Commander command tree.
 *
 * @module @rfmedia/common/completion
 */

import type { Command } from "commander";

import { emitBash } from "./bash.js";
import { emitFish } from "./fish.js";
import { buildCompletionTree, type CompletionTree, type ValueHints } from "./tree.js";
import { emitZsh } from "./zsh.js";

export { buildCompletionTree } from "./tree.js";
export type { CompletionTree, ValueHints, ValueSpec } from "./tree.js";

/** Shells a completion script can be generated for. */
export type CompletionShell = "bash" | "zsh" | "fish";

const EMITTERS: Readonly<Record<CompletionShell, (tree: CompletionTree) => string>> = {
  bash: emitBash,
  zsh: emitZsh,
  fish: emitFish,
};

/**
 * Generates a completion script for a Commander program.
 *
 * @param shell - Target shell
 * @param program - The root command, with every subcommand registered
 * @param hints - Candidates for values the tree does not describe
 */
export function generateCompletionScript(
  shell: CompletionShell,
  program: Command,
  hints?: ValueHints,
): string {
  return EMITTERS[shell](buildCompletionTree(program, hints));
}
