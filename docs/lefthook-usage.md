# Lefthook — Git Hooks for rfmedia-apps

This project uses [lefthook](https://github.com/evilmartians/lefthook) — a fast, cross-platform git
hook manager — to run linters, formatters, and validation automatically around git operations.

---

## First-time setup

Run the bootstrap once per checkout:

```bash
./scripts/install-lefthook.sh
```

The script runs `npm install` for the project's devDependencies, installs the `lefthook` binary if it
is not on `PATH` (via Homebrew, Go, Cargo, or pipx), and wires hooks via `lefthook install`. It is
safe to re-run.

---

## What the hooks do

| Stage        | Purpose                                                             | When it fires            |
| ------------ | ------------------------------------------------------------------- | ------------------------ |
| `pre-commit` | Prettier-format staged files; run `scripts/secrets-policy-check.sh` | Before each `git commit` |
| `pre-push`   | Run the test suite (`npm run test:run`)                             | Before each `git push`   |
| `commit-msg` | Validate commit message against Conventional Commits via commitlint | On each `git commit`     |

The `prettier` pre-commit command receives `{staged_files}` (filtered by its `glob`) so it only
touches files in the git index, and re-stages the files it rewrites via `stage_fixed: true`. The
`secrets-policy` command scans the repository regardless of which files are staged. To format the
whole tree manually, run `npm run format`; `npm run format:check` verifies without writing.

---

## Bypassing hooks

- **One commit**: `git commit --no-verify`
- **One push**: `git push --no-verify`
- **All hooks, one command**: `LEFTHOOK=0 git commit ...`
- **In CI**: hooks are only wired by `lefthook install` (run by `./scripts/install-lefthook.sh`),
  which CI never runs, so they do not fire there. CI enforces the secrets policy and tests through
  its own workflows.

---

## Extending the config

Edit `lefthook.yml` at the project root. Common additions:

```yaml
pre-commit:
  commands:
    custom-check:
      run: npm run lint
      glob: "*.ts"
```

See the
[lefthook documentation](https://github.com/evilmartians/lefthook/blob/master/docs/configuration.md)
for the full schema, placeholders (`{staged_files}`, `{all_files}`, `{1}`, etc.), and available
lifecycle stages (`pre-commit`, `commit-msg`, `pre-push`, `post-checkout`, `post-merge`, …).

---

## Troubleshooting

- **Hook didn't fire**: run `lefthook dump` to confirm the config is loaded, then
  `ls -la .git/hooks/` to confirm the hook files are present.
- **Hook fires but fails immediately**: the binary may not be on `$PATH`. The install script installs
  it globally via Homebrew, Go, Cargo, or pipx when it is missing. Re-run
  `./scripts/install-lefthook.sh`.
- **Pre-push tests fail locally but pass in CI**: `npm run test:run` runs via
  `scripts/test-run.sh`, which forces `umask 022` and unsets `FORCE_COLOR`. Shells with
  `umask 002` or agent environments that export `FORCE_COLOR` otherwise fail filesystem and
  tag-writer security tests. Re-run `npm run test:run` directly rather than invoking vitest with
  inherited shell settings.
- **Need to skip a specific file**: add an `exclude:` glob under the command in `lefthook.yml`. See
  the docs linked above.

---

## Migrating from another hook manager

If contributors previously used `pre-commit` (the Python framework) or `husky`:

```bash
# pre-commit framework
pre-commit uninstall

# husky
rm -rf .husky
```

Then run `./scripts/install-lefthook.sh` to rewrite `.git/hooks/` cleanly.
