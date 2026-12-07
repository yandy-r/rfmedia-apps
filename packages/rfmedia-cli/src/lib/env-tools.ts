/**
 * Environment variable injection tools for rfmedia CLI
 *
 * Supports:
 * - op (1Password CLI): Secrets from 1Password vaults via `op://` references
 *
 * When --use-op is specified, the CLI re-executes itself under `op run` to
 * inject environment variables before config loading.
 */

/**
 * Build command arguments for running with environment injection
 *
 * @param tool - The tool to use (only `op` is supported)
 * @param envFile - Path to the environment file holding `op://` references
 * @returns Command and arguments to prepend to the CLI command
 */
export function buildEnvCommand(
  tool: "op",
  envFile: string,
): {
  command: string;
  args: string[];
} {
  switch (tool) {
    case "op":
      // Masking rewrites resolved values in captured stdout.
      return {
        command: "op",
        args: ["run", "--no-masking", "--env-file", envFile, "--"],
      };
  }
}
