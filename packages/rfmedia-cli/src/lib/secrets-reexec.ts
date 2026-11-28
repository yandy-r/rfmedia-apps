/**
 * Secrets injection re-execution module for rfmedia CLI
 *
 * When the --use-op option is detected, the CLI re-executes itself under the
 * 1Password CLI wrapper (e.g., `op run --env-file .env -- rfmedia ...`).
 * This ensures environment variables are available during config loading for
 * template resolution.
 *
 * @module rfmedia-cli/lib/secrets-reexec
 */

import { spawn } from "node:child_process";
import { checkOp, envFileExists, buildEnvCommand } from "./env-tools.js";

/**
 * Result of detecting secrets options in argv
 */
export interface SecretsDetectionResult {
  /** Whether re-execution is needed */
  shouldReexec: boolean;
  /** The tool to use for re-execution */
  tool?: "op";
  /** Path to the environment file */
  envFile?: string;
  /** Error message if detection failed */
  error?: string;
  /** Filtered argv with secrets options removed */
  filteredArgv?: string[];
}

/**
 * Detect the --use-op option from argv BEFORE Commander parses it.
 *
 * This is necessary because the secrets wrapper must be applied before any
 * module imports that might read environment variables (like config loading).
 *
 * @param argv - The process.argv array
 * @returns Detection result indicating whether re-execution is needed
 */
export function detectSecretsOption(argv: string[]): SecretsDetectionResult {
  let useOp: string | undefined;
  const filteredArgv: string[] = [];
  let i = 0;

  // Skip node and script path
  filteredArgv.push(argv[0] ?? "");
  filteredArgv.push(argv[1] ?? "");

  for (i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === "--use-op") {
      // Next arg is the file
      i++;
      useOp = argv[i];
      if (!useOp) {
        return {
          shouldReexec: false,
          error: "--use-op requires a file path argument",
        };
      }
    } else if (arg.startsWith("--use-op=")) {
      useOp = arg.slice("--use-op=".length);
    } else {
      filteredArgv.push(arg);
    }
  }

  // No secrets options found
  if (useOp === undefined) {
    return {
      shouldReexec: false,
    };
  }

  return {
    shouldReexec: true,
    tool: "op",
    envFile: useOp,
    filteredArgv,
  };
}

/**
 * Execute the CLI under the 1Password CLI secrets wrapper (`op run`)
 *
 * This spawns a new process with the wrapper command prepended, which will
 * inject environment variables before the CLI starts.
 *
 * @param result - The detection result from detectSecretsOption
 * @returns The exit code from the wrapped process
 */
export async function executeWithSecretsWrapper(result: SecretsDetectionResult): Promise<number> {
  if (!result.tool || !result.envFile || !result.filteredArgv) {
    throw new Error("Invalid secrets detection result");
  }

  // Validate tool availability
  const check = await checkOp();
  if (!check.available) {
    console.error(`Error: ${check.error}`);
    return 1;
  }

  // Validate env file exists
  const fileExists = await envFileExists(result.envFile);
  if (!fileExists) {
    console.error(`Error: Environment file not found: ${result.envFile}`);
    return 1;
  }

  // Build the wrapper command
  const envCommand = buildEnvCommand(result.tool, result.envFile);

  // The CLI command is the script path from filtered argv
  const cliScript = result.filteredArgv[1];
  if (!cliScript) {
    throw new Error("Could not determine CLI script path");
  }

  // Build full command: node script.js [remaining args]
  // We skip argv[0] (node) since spawn will use it implicitly
  const cliArgs = result.filteredArgv.slice(2);

  // Final command: op run --env-file .env -- node script.js [args]
  const fullArgs = [
    ...envCommand.args,
    process.execPath, // node binary
    cliScript,
    ...cliArgs,
  ];

  return new Promise((resolve) => {
    const proc = spawn(envCommand.command, fullArgs, {
      stdio: "inherit",
      env: process.env,
    });

    proc.on("close", (code) => {
      resolve(code ?? 1);
    });

    proc.on("error", (error) => {
      console.error(`Error executing ${envCommand.command}: ${error.message}`);
      resolve(1);
    });
  });
}
