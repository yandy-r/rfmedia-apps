# Lefthook — Git Hooks for rfmedia-apps

This project uses [lefthook](https://github.com/evilmartians/lefthook) — a fast, cross-platform git
hook manager — to run linters, formatters, and validation automatically around git operations.

---

## First-time setup

Hooks are set up by the normal dependency install:

```bash
npm install
```

`lefthook` is a devDependency, and the root `prepare` script runs `lefthook install` after every
`npm install` or `npm ci`. It is safe to re-run. `prepare` skips the hooks when:

- `CI` is set
- `LEFTHOOK=0` is set (`LEFTHOOK=0 npm install`)
- the directory is not a Git checkout (for example, a source archive)
- lefthook is not installed (`npm ci --omit=dev`)

`npm install --ignore-scripts` skips them too. The `allowScripts` entry in `package.json` turns off
lefthook's own postinstall script, which would install hooks without these checks.

Git worktrees share one hooks directory, so installing in one worktree turns the hooks on for every
worktree of the clone.

---

## What the hooks do

| Stage        | Purpose                                                             | When it fires            |
| ------------ | ------------------------------------------------------------------- | ------------------------ |
| `pre-commit` | Prettier-format staged files; run `scripts/secrets-policy-check.sh` | Before each `git commit` |
| `pre-push`   | Run the test suite (`npm run test:run`)                             | Before each `git push`   |
| `commit-msg` | Validate commit message against Conventional Commits via commitlint | On each `git commit`     |

Some tests need tools that a workstation may not have. Without the tool they skip and print the
reason. GitHub Actions never skips them: a missing tool fails the run there.

| Tool                                        | Tests that need it                                                | Package                                             |
| ------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| `bash`, `zsh`, `fish`                       | rf-common shell completion                                        | Same name                                           |
| Static `/usr/bin/busybox` or `/bin/busybox` | rfapps environment capture, backups and `deploy --validate-first` | `busybox-static` (Debian, Ubuntu), `busybox` (Arch) |

The `prettier` pre-commit command receives `{staged_files}` (filtered by its `glob`) so it only
touches files in the git index, and re-stages the files it rewrites via `stage_fixed: true`. The
`secrets-policy` command scans the repository regardless of which files are staged. To format the
whole tree manually, run `npm run format`; `npm run format:check` verifies without writing.

---

## Bypassing hooks

- **One commit**: `git commit --no-verify`
- **One push**: `git push --no-verify`
- **All hooks, one command**: `LEFTHOOK=0 git commit ...`
- **In CI**: `prepare` does nothing when `CI` is set, so hooks are never wired there. CI enforces the
  secrets policy and tests through its own workflows.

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

- **Hook didn't fire**: run `npx lefthook dump` to confirm the config is loaded, then
  `ls -la .git/hooks/` to confirm the hook files are present.
- **Hook fires but fails immediately**: `node_modules` may be missing or out of date. Re-run
  `npm install`.
- **`npm install` fails because `core.hooksPath` is set**: another hook manager (such as husky) or your
  global Git config set it. Run `git config --show-origin --get core.hooksPath` to find out where. For a
  repository setting, run `git config --unset-all --local core.hooksPath` and install again. To keep the
  setting, use `LEFTHOOK=0 npm install`.
- **Pre-push tests fail locally but pass in CI**: `npm run test:run` runs via
  `scripts/test-run.sh`, which forces `umask 022` and unsets `FORCE_COLOR`. Shells with
  `umask 002` or agent environments that export `FORCE_COLOR` otherwise fail filesystem and
  tag-writer security tests. Re-run `npm run test:run` directly rather than invoking vitest with
  inherited shell settings.
- **Tests fail with `Could not locate the bindings file`**: the `better-sqlite3` install script did
  not run, usually because of `--ignore-scripts`. Run `npm rebuild better-sqlite3`. npm 12 runs only
  the install scripts that `allowScripts` in `package.json` allows.
- **SQLite tests fail with a `NODE_MODULE_VERSION` mismatch**: `better-sqlite3` was built for another
  Node.js version. Use the version in `.mise.toml`, or run `npm rebuild better-sqlite3`.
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
git config --unset-all --local core.hooksPath
```

Then run `npm install` to rewrite `.git/hooks/` cleanly.
