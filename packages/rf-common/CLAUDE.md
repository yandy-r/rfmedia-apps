# CLAUDE.md

Guidance for coding agents working in `packages/rf-common` (`@rfmedia/common`). This file holds
structure, commands and conventions only. The public API, with examples, is documented in
`README.md`.

Repository-wide rules (GitHub issue/PR templates, formatting, `any` ban) are in the root
`CLAUDE.md` and are not repeated here.

## Project Overview

Shared utilities for rfapps-cli and rfmedia-cli: logging, output formats, progress display, prompts,
secrets injection, error formatting, environment-tool checks and shared MCP runtime helpers.

## Tech Stack

- TypeScript (ES2023), ESM with NodeNext resolution (`.js` extensions required in imports)
- Node.js >= 24.22.1
- `listr2` (task lists and spinners), `picocolors` (colors)

## Project Structure

```text
src/
├── index.ts        # Main entry; re-exports the public API
├── logger.ts       # Colored stderr logging, debug mode
├── output.ts       # Output format state (json/yaml/csv/table/text), machine-format detection
├── formatters/     # JSON, YAML and CSV serializers
├── progress.ts     # runTasks() and withSpinner() over listr2, silent in machine formats
├── prompt.ts       # confirm(), confirmWithDefault(), prompt()
├── interactive.ts  # TTY detection and cancellation handling
├── secrets.ts      # {{ VAR }} template injection for config files
├── errors.ts       # Error formatter registry, formatError(), handleCliError()
├── env-tools.ts    # checkOp(), checkExternalTool(), envFileExists()
├── utils.ts        # isRecord(), isPlainRecord(), errorMessage(), hasErrnoCode(), sleep()
└── mcp/            # Shared MCP core: tool registry, schemas, error envelopes, server
```

`package.json` also publishes subpath exports (`./logger`, `./progress`, `./prompt`,
`./env-tools`, `./completion`, `./utils`). A new subpath needs a matching `exports` entry.

## Development Commands

```bash
npm run build       # Clean + tsc
npm run typecheck
npm run test:run    # Single run (npm test = watch mode)
npm run test:coverage
npm run clean
```

## Conventions

### Output

- All log output goes to stderr; stdout is reserved for data.
- Machine-readable formats (`json`, `yaml`, `csv`) suppress human-readable logs and progress
  rendering. Check with `isMachineFormat()` rather than re-deriving it.
- `outputJson()` writes only in JSON mode; `output()` / `outputSuccess()` print unprefixed
  user-facing messages.
- The logger is intentionally minimal. Callers that need a custom level use the exported `colors`
  and write to stderr themselves.

### Prompts

- Prompts use raw-mode keypress detection and drain stdin first, to ignore stale input left by Ink
  UIs.
- Non-TTY environments return defaults (`false` for `confirm`, `true` for `confirmWithDefault`)
  instead of blocking.

### Secrets

- Run `injectSecrets()` on the raw file content **before** YAML/JSON parsing so value types survive.
- `validateConfigSize()` rejects configs over 1 MB (`ConfigSizeError`); a missing variable throws
  `SecretsInjectionError`.
- Log variable names, never values. No module in this package may log a secret or token.

### Errors

- `handleCliError()` formats, prints and exits; `formatError()` always returns a `FormattedError`.
- Formatters are checked in registration order, so consumers register specific before generic.
  Consuming packages register their own formatters (`registerErrorFormatter`); this package ships
  formatters only for its own errors (`SecretsInjectionError`, `ConfigSizeError`).
- The formatter registry is a module-level singleton. Tests register formatters in `beforeAll`, not
  `beforeEach`, and mock `process.exit` when exercising `handleCliError()`.

### Code

- No `any`; use `unknown` with type guards. Exported functions have explicit return types and JSDoc.
- Throw specific error classes with context (file paths, variable names).
- Keep the package dependency-light: it is imported by every CLI at startup.

## Adding a Utility

1. Create `src/<name>.ts` with JSDoc on every export, plus `src/<name>.test.ts`.
2. Re-export the public names from `src/index.ts`.
3. Add a subpath export in `package.json` only if callers need it.
4. Document the API in `README.md`.
5. Rebuild (`npm run build`) before consuming packages typecheck against it.
