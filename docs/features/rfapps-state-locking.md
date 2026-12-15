# rfapps State Mutation Locking

`rfapps` serializes state-changing CLI commands and MCP tools with a private cross-process lock in
the selected state directory so concurrent mutations cannot race against Docker or corrupt
deployment history.

## Lock Location and Metadata

- New and XDG-based installations use `~/.config/rfapps/lock`.
- An existing legacy `~/.rfapps` state directory uses `~/.rfapps/lock` only when `~/.config/rfapps`
  does not exist.
- The lock is a private directory containing one owner-token file named by a unique `lockId`, plus
  metadata recording `operation`, `who`, `when`, and `lockId`.

When a second mutation starts while a lock is held, it fails before reaching Docker or writing
deployment state and reports who owns the active operation.

## Locked vs Lock-Free Commands

| Category                       | Commands                                                                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Acquires global state lock** | `pull`, `build`, `deploy`, `stop`, `rebuild`, `delete`, `prune`, `apply`, `rollback`, `drift import`, `import --adopt`, real `backup` creation, `state rebuild --rewrite`, `harden --apply`, and apply modes for `plan`, `update`, and `reconcile`                                                     |
| **Lock-free**                  | Read-only commands (`status`, `health`, `doctor`, `audit`, `lint`, `history`, `tag`, `drift detect`/`show`, `import` preview, `reconcile` preview, `plan` preview, `update` preview), report-only modes, global `--dry-run`, `state export`, report-phase `state rebuild`, and offline `backup verify` |

Notes on specific lock-free and dual-lock boundaries:

- `rfapps state export` uses SQLite's online backup API, which is safe under a concurrent writer; a
  precautionary backup is never blocked by a stuck lock.
- Report-phase `rfapps state rebuild` reads only and takes no lock.
- `backup` creation, `update --apply`, and `reconcile --auto-apply` also hold a
  project-and-Docker-context lifecycle lock as a second safety boundary.

## Stale Lock Handling and `force-unlock`

Locks older than **10 minutes** are reported as stale, but `rfapps` never removes them
automatically because long-running mutations (such as large staged rollouts or cold backups) may
legitimately exceed that threshold.

Verify that no `rfapps` CLI or MCP mutation is still active before running `rfapps force-unlock`:

```bash
rfapps force-unlock
rfapps force-unlock --yes
```

Behavior:

- Displays the current `operation`, `owner`, `timestamp`, and lock status when metadata is valid.
- Interactive text mode requires confirmation; global `--yes` skips the prompt.
- Machine output (`--json` or `--output yaml`) requires `--yes` for actual removal.
- Global `--dry-run` reports the lock without prompting or removing it.
- Removal verifies and deletes only the exact `lockId` owner-token file, then removes the directory
  non-recursively; a changed or replacement lock fails closed.

## Related Documentation

- [rfapps State Rebuild](rfapps-state-rebuild.md) - State database paths, export, and recovery
- [rfapps Staged Rollout](rfapps-staged-rollout.md) - 10-minute lock-hold budget during staged
  deploys
- [rfapps Backup](rfapps-backup.md) - Project-and-Docker-context lifecycle lock for backups
- [rfapps Harden Command](rfapps-harden-command.md) - Global lock during `harden --apply`
