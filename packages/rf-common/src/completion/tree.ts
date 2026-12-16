/**
 * Commander command tree walker for shell completion.
 *
 * Flattens a live Commander program into the lookup tables the bash, zsh and fish
 * emitters print. Commands, options, choices and arguments all come from the tree, so a
 * new flag is completable without touching completion code.
 *
 * @module @rfmedia/common/completion
 */

import type { Argument, Command, Option } from "commander";

/** How to complete one option value or positional argument. */
export interface ValueSpec {
  /** Fixed candidates, known when the script is generated. */
  words?: readonly string[];
  /**
   * Shell command run at completion time that prints one candidate per line. It is
   * emitted verbatim, so it must be a trusted constant that parses in all three shells.
   */
  command?: string;
  /** Complete filesystem paths. */
  path?: "file" | "directory";
  /** The value is a comma-separated list; complete the segment after the last comma. */
  list?: boolean;
}

/**
 * Values Commander cannot describe, such as names read from configuration.
 *
 * Keys, most specific first: `<command path>:--flag`, `--flag`, `<placeholder>` for
 * options; `<command path>:<argument>` or `<argument>` for positionals (the argument name
 * is written in angle brackets). A key that matches nothing is an error.
 */
export type ValueHints = Readonly<Record<string, ValueSpec>>;

/** A completion candidate with its help text. */
export interface Candidate {
  name: string;
  description: string;
}

/** What can be typed at one command. The root command has path `""`. */
export interface CompletionNode {
  path: string;
  commands: Candidate[];
  options: Candidate[];
}

/** Flattened command tree. Table keys have the form `<command path>:<token>`. */
export interface CompletionTree {
  /** Executable name. */
  name: string;
  nodes: CompletionNode[];
  /** Subcommand names and aliases, mapped to the canonical path they lead to. */
  children: { keys: string[]; path: string }[];
  /**
   * Every value slot: `--flag` for options, `@<index>` for positionals and `@rest` for a
   * variadic positional. An empty spec is an option that takes free text.
   */
  values: { keys: string[]; spec: ValueSpec }[];
}

const DIRECTORY_WORDS = new Set(["dir", "directory", "folder", "destination"]);
const FILE_WORDS = new Set(["file", "files", "path", "paths", "manifest"]);

/** Infers path completion from a placeholder such as `<plan-file>` or `<planPath>`. */
function inferSpec(placeholder: string): ValueSpec {
  const words = placeholder
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .split(/[^a-z]+/);
  if (words.some((word) => DIRECTORY_WORDS.has(word))) return { path: "directory" };
  if (words.some((word) => FILE_WORDS.has(word))) return { path: "file" };
  return {};
}

function optionFlags(option: Option): string[] {
  return [option.short, option.long].filter((flag): flag is string => flag != null);
}

function optionPlaceholder(option: Option): string {
  return /[<[]([^>\]]+)[>\]]/.exec(option.flags)?.[1]?.replace(/\.\.\.$/, "") ?? "";
}

function takesValue(option: Option): boolean {
  return option.required || option.optional;
}

function toCandidate(name: string, description: string): Candidate {
  return { name, description: description.replace(/\s+/g, " ").trim() };
}

/**
 * Flattens a Commander program into completion tables.
 *
 * @param program - The root command, with every subcommand registered
 * @param hints - Candidates for values the tree does not describe
 * @throws {Error} When a hint matches no option or argument in the tree
 */
export function buildCompletionTree(program: Command, hints: ValueHints = {}): CompletionTree {
  const unusedHints = new Set(Object.keys(hints));
  const nodes: CompletionNode[] = [];
  const children: CompletionTree["children"] = [];
  const values = new Map<string, { keys: string[]; spec: ValueSpec }>();

  function findHint(candidates: string[]): ValueSpec | undefined {
    const matches = candidates.filter((key) => Object.hasOwn(hints, key));
    for (const key of matches) unusedHints.delete(key);
    return matches[0] === undefined ? undefined : hints[matches[0]];
  }

  function addValue(keys: string[], spec: ValueSpec): void {
    const id = JSON.stringify([spec.words, spec.command, spec.path, spec.list]);
    const group = values.get(id) ?? { keys: [], spec };
    group.keys.push(...keys);
    values.set(id, group);
  }

  function specFor(path: string, name: string, choices: string[] | undefined, flag?: string) {
    const placeholder = `<${name}>`;
    const keys =
      flag === undefined
        ? [`${path}:${placeholder}`, placeholder]
        : [`${path}:${flag}`, flag, placeholder];
    return findHint(keys) ?? (choices ? { words: choices } : inferSpec(name));
  }

  function optionSpec(path: string, option: Option): ValueSpec {
    const flag = option.long ?? option.short ?? "";
    return specFor(path, optionPlaceholder(option), option.argChoices, flag);
  }

  function argumentSpec(path: string, argument: Argument): ValueSpec {
    return specFor(path, argument.name(), argument.argChoices);
  }

  /** `inherited` holds value options of every ancestor: Commander accepts them here too. */
  function visit(command: Command, path: string, inherited: Map<string, ValueSpec>): void {
    const help = command.createHelp();
    const ownOptions = help.visibleOptions(command);
    const ownFlags = new Set(ownOptions.flatMap(optionFlags));
    const offered = ownOptions.map((option) => ({ option, flags: optionFlags(option) }));
    if (command !== program) {
      for (const option of program.createHelp().visibleOptions(program)) {
        const flags = optionFlags(option).filter((flag) => !ownFlags.has(flag));
        if (flags.length > 0) offered.push({ option, flags });
      }
    }

    // Hidden options are not offered, but their values must still be skipped over.
    const valueFlags = new Map(inherited);
    for (const option of command.options) {
      const spec = takesValue(option) ? optionSpec(path, option) : undefined;
      for (const flag of optionFlags(option)) {
        if (spec) valueFlags.set(flag, spec);
        else valueFlags.delete(flag);
      }
    }
    for (const [flag, spec] of valueFlags) addValue([`${path}:${flag}`], spec);

    command.registeredArguments.forEach((argument, index) => {
      const spec = argumentSpec(path, argument);
      // Free-text positionals have nothing to offer, so the shell falls back to options.
      if (Object.keys(spec).length === 0) return;
      addValue([`${path}:@${argument.variadic ? "rest" : index}`], spec);
    });

    // `visibleCommands` also returns Commander's implicit `help` command, which would add
    // an entry to every group; `--help` is already offered.
    const subcommands = help
      .visibleCommands(command)
      .filter((candidate) => command.commands.includes(candidate));
    nodes.push({
      path,
      commands: subcommands.map((sub) => toCandidate(sub.name(), sub.description())),
      options: offered.flatMap(({ option, flags }) =>
        flags.map((flag) => toCandidate(flag, option.description)),
      ),
    });

    for (const sub of subcommands) {
      const subPath = path === "" ? sub.name() : `${path} ${sub.name()}`;
      children.push({
        keys: [sub.name(), ...sub.aliases()].map((name) => `${path}:${name}`),
        path: subPath,
      });
      visit(sub, subPath, valueFlags);
    }
  }

  visit(program, "", new Map());

  if (unusedHints.size > 0) {
    throw new Error(
      `Completion hints match nothing in the ${program.name()} command tree: ${[...unusedHints].join(", ")}`,
    );
  }
  return { name: program.name(), nodes, children, values: [...values.values()] };
}

/** Shell-safe identifier derived from the executable name. */
export function identifier(tree: CompletionTree): string {
  return tree.name.replace(/[^A-Za-z0-9_]/g, "_");
}
