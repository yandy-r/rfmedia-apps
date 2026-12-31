import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Command, Option } from "commander";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildCompletionTree,
  generateCompletionScript,
  type CompletionShell,
  type ValueHints,
} from "./index.js";

const HINTS: ValueHints = {
  "--service": { words: ["plex", "plex-music", "it's $(odd)"], command: "echo sonarr" },
  "--services": { words: ["plex", "sonarr"], list: true },
  "preset:<ref>": { words: ["builtin:balanced", "builtin:lossless"] },
};

function createProgram(): Command {
  const program = new Command("demo")
    .version("1.0.0")
    .option("-v, --verbose", "Show detail")
    .addOption(new Option("--output <format>", "Output format").choices(["json", "text"]))
    .addOption(new Option("--secret <value>", "Internal").hideHelp());

  program
    .command("deploy")
    .description('Deploy: it\'s the \\ "main" one')
    .option("-s, --service <name>", "Target one")
    .option("--services <names>", "Target many")
    .option("--workers <n>", "Free text")
    .option("--no-sidecars", "Skip sidecars")
    .option("-v", "Own short flag");
  const backup = program
    .command("backup")
    .description("Back up")
    .option("--destination <directory>", "Where")
    .option("-s, --service <name>", "Target one");
  backup.command("verify").alias("check").description("Verify").argument("<manifest>", "Manifest");
  const plan = program.command("plan").description("Plan things");
  plan.command("show").description("Show a plan").argument("<name>").argument("[files...]");
  // The same leaf name under another parent must not leak options either way.
  const drift = program.command("drift").description("Drift");
  drift.command("show").description("Show drift").option("--report-only", "Report");
  program.command("preset").description("Preset").argument("<ref>");
  program.command("internal", { hidden: true }).option("--danger", "Hidden");
  // Overrides the root option of the same name.
  program.command("export").description("Export").option("--output <path>", "Target file");
  return program;
}

describe("buildCompletionTree", () => {
  it("derives commands, options and aliases from the Commander tree", () => {
    const tree = buildCompletionTree(createProgram(), HINTS);
    const node = (path: string) => tree.nodes.find((candidate) => candidate.path === path);

    expect(node("")?.commands.map(({ name }) => name)).toEqual([
      "deploy",
      "backup",
      "plan",
      "drift",
      "preset",
      "export",
    ]);
    expect(node("deploy")?.options.map(({ name }) => name)).toEqual([
      "-s",
      "--service",
      "--services",
      "--workers",
      "--no-sidecars",
      "-v",
      "-h",
      "--help",
      "-V",
      "--version",
      "--verbose",
      "--output",
    ]);
    expect(tree.children).toContainEqual({
      keys: ["backup:verify", "backup:check"],
      path: "backup verify",
    });
    expect(node("internal")).toBeUndefined();
  });

  it("rejects a hint that matches nothing, so renamed flags cannot drift", () => {
    expect(() => buildCompletionTree(createProgram(), { ...HINTS, "--gone": {} })).toThrow(
      "Completion hints match nothing in the demo command tree: --gone",
    );
  });

  it("lets a subcommand option shadow the root option of the same name", () => {
    const tree = buildCompletionTree(createProgram(), HINTS);
    const spec = (key: string) => tree.values.find(({ keys }) => keys.includes(key))?.spec;
    expect(spec("deploy:--output")).toEqual({ words: ["json", "text"] });
    expect(spec("export:--output")).toEqual({ path: "file" });
  });
});

/** Runs a generated script in its shell and returns what it offers for `line`. */
type Complete = (words: string[]) => string[];

const FILE = "<files>";
const DIRECTORY = "<directories>";

function run(command: string, args: string[], cwd: string): string[] {
  const env = { PATH: process.env["PATH"], HOME: cwd, TERM: "dumb" };
  const result = spawnSync(command, args, { encoding: "utf8", cwd, env });
  expect(result.stderr).toBe("");
  return result.stdout.split("\n").filter(Boolean);
}

const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

const runners: Record<CompletionShell, (scriptPath: string, cwd: string) => Complete> = {
  bash: (scriptPath, cwd) => (words) => {
    // Readline hands = and : over as separate words.
    const pieces = words.flatMap((word) => (word === "" ? [""] : word.match(/[=:]+|[^=:]+/g)!));
    const harness = `
      source ${quote(scriptPath)}
      compopt() { case "$2" in default) echo '${FILE}' ;; dirnames) echo '${DIRECTORY}' ;; esac; }
      COMP_WORDS=(demo ${pieces.map(quote).join(" ")}) COMP_CWORD=${pieces.length}
      _demo_completions
      ((\${#COMPREPLY[@]} == 0)) || printf '%s\\n' "\${COMPREPLY[@]}"`;
    const kept = words.at(-1)!.slice(0, words.at(-1)!.length - pieceLength(pieces.at(-1)!));
    // Replies replace only the last piece; restore the rest so every shell compares equal.
    return run("bash", ["--norc", "-c", harness], cwd).map((reply) =>
      reply === FILE || reply === DIRECTORY ? reply : kept + reply,
    );
  },
  zsh: (scriptPath, cwd) => (words) => {
    // Minimal stand-ins for the compsys builtins, which only work inside the line editor.
    const harness = `
      compset() { local p="\${@[-1]}"; [[ "$2" == 1 ]] && { IPREFIX+="\${PREFIX%%=*}="; PREFIX="\${PREFIX#*=}"; return }
        [[ "$PREFIX" == *,* ]] && { IPREFIX+="\${PREFIX%,*},"; PREFIX="\${PREFIX##*,}"; } }
      offer() { local c; for c in "$@"; do [[ "$c" == "$PREFIX"* ]] && print -r -- "$IPREFIX$c"; done; }
      compadd() { offer "\${(@P)2}"; }
      _describe() { local entry; for entry in "\${(@P)@[-1]}"; do offer "\${entry%%:*}"; done; }
      _files() { [[ "$1" == -/ ]] && echo '${DIRECTORY}' || echo '${FILE}'; }
      source ${quote(scriptPath)}
      words=(demo ${words.map(quote).join(" ")}) CURRENT=${words.length + 1}
      PREFIX=${quote(words.at(-1)!)} IPREFIX=
      _demo || true`;
    return run("zsh", ["-f", "-c", harness], cwd);
  },
  fish: (scriptPath, cwd) => (words) => {
    const harness = `
      source ${quote(scriptPath)}
      function __fish_complete_path; echo '${FILE}'; end
      function __fish_complete_directories; echo '${DIRECTORY}'; end
      __demo_complete`;
    // `commandline` has no buffer outside an interactive shell.
    const tokens = ["demo", ...words.slice(0, -1)].map(quote).join(" ");
    const stub = `function commandline; switch $argv[1]; case -opc; printf '%s\\n' ${tokens}; case -ct; echo ${quote(words.at(-1)!)}; end; end`;
    const current = words.at(-1)!;
    return run("fish", ["--no-config", "-c", `${stub}\n${harness}`], cwd)
      .map((line) => line.split("\t")[0]!)
      .map((reply) => (reply.endsWith(FILE) ? FILE : reply.endsWith(DIRECTORY) ? DIRECTORY : reply))
      .filter((reply) => reply === FILE || reply === DIRECTORY || reply.startsWith(current));
  },
};

function pieceLength(piece: string): number {
  return /^[=:]+$/.test(piece) ? 0 : piece.length;
}

function isInstalled(shell: string): boolean {
  return spawnSync(shell, ["-c", "exit 0"]).status === 0;
}

describe.each(["bash", "zsh", "fish"] as const)("%s script", (shell) => {
  // GitHub Actions installs all three and must not skip. A developer machine may lack one, and may
  // set CI itself.
  const skip = !isInstalled(shell) && process.env["GITHUB_ACTIONS"] !== "true";
  if (skip) process.stderr.write(`Skipping ${shell} completion tests: ${shell} is not installed\n`);

  describe.skipIf(skip)("in a real shell", () => {
    let directory: string;
    let complete: Complete;

    beforeAll(() => {
      directory = mkdtempSync(join(tmpdir(), "rf-completion-"));
      mkdirSync(join(directory, "music"));
      const scriptPath = join(directory, "script");
      writeFileSync(scriptPath, generateCompletionScript(shell, createProgram(), HINTS));
      complete = runners[shell](scriptPath, directory);
    });
    afterAll(() => rmSync(directory, { recursive: true, force: true }));

    it("parses", () => {
      execFileSync(shell, ["-n", join(directory, "script")]);
    });

    it.each<[string, string[], string[]]>([
      ["top-level commands", ["p"], ["plan", "preset"]],
      ["commands after root options", ["-v", "--output", "json", "dep"], ["deploy"]],
      ["options by prefix", ["deploy", "--ser"], ["--service", "--services"]],
      ["negated options", ["deploy", "--no"], ["--no-sidecars"]],
      ["inherited root options", ["deploy", "--verb"], ["--verbose"]],
      ["choices", ["--output", ""], ["json", "text"]],
      ["choices after =", ["deploy", "--output=j"], ["--output=json"]],
      ["hinted words and command output", ["deploy", "-s", "s"], ["sonarr"]],
      ["values verbatim, without expansion", ["deploy", "-s", "it"], ["it's $(odd)"]],
      ["the last list segment", ["deploy", "--services", "plex,so"], ["plex,sonarr"]],
      ["a list after =", ["deploy", "--services=plex,so"], ["--services=plex,sonarr"]],
      ["values containing a colon", ["preset", "builtin:l"], ["builtin:lossless"]],
      ["nothing for free text", ["deploy", "--workers", ""], []],
      ["nested commands", ["backup", ""], ["verify"]],
      ["nested commands after parent options", ["backup", "-s", "plex", "v"], ["verify"]],
      ["an option value equal to a command", ["backup", "-s", "verify", "v"], ["verify"]],
      ["arguments of an aliased command", ["backup", "check", ""], [FILE]],
      ["file placeholders", ["export", "--output", ""], [FILE]],
      ["directory placeholders", ["backup", "--destination", ""], [DIRECTORY]],
      ["variadic arguments", ["plan", "show", "a", "b", ""], [FILE]],
      ["leaf options per parent", ["drift", "show", "--rep"], ["--report-only"]],
      ["no options from a same-named leaf", ["plan", "show", "--rep"], []],
      ["no options after --", ["deploy", "--", "--ser"], []],
      ["no hidden commands", ["int"], []],
      ["values of hidden options as consumed", ["--secret", "deploy", "pl"], ["plan"]],
    ])("completes %s", (_label, words, expected) => {
      expect(complete(words)).toEqual(expected);
    });

    it("offers options where nothing else can be typed", () => {
      expect(complete(["deploy", ""])).toEqual(expect.arrayContaining(["--service", "--help"]));
    });
  });
});

it("gives zsh and fish the command descriptions", () => {
  for (const shell of ["zsh", "fish"] as const) {
    expect(generateCompletionScript(shell, createProgram(), HINTS)).toContain("Show a plan");
  }
});
