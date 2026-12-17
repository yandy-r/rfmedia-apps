## Summary

Describe the problem and the outcome of this change in 2-5 bullets.

## Evidence

<!--
Run /ycc:pr-evidence (the ycc pr-evidence skill) before opening or updating this PR.
Paste proof the change works: a test that fails on the base and passes on the branch,
before/after command or API output, or log lines. UI changes: before/after screenshots.
Performance changes: base-vs-branch benchmarks.
Docs/CI/dependency-only PRs write one line instead, e.g.
`Evidence: none needed (docs-only change).`
"Tests pass" alone is not evidence.
-->

## Changes

- List key implementation changes.
- Include affected packages/services where relevant.

## Testing

- [ ] `npm run ...`
- [ ] `npm run ...`
- [ ] Include command results (pass/fail) in this section.

## Related Issues

Closes #

## Breaking Changes

- [ ] None
- [ ] Yes (describe below)

## Risk and Rollback

- Risk level: Low / Medium / High
- Primary risk:
- Rollback plan:

## Checklist

- [ ] I ran targeted tests/typecheck and listed exact commands.
- [ ] I updated docs or explained why docs are not needed.
- [ ] I reviewed scope for regressions and side effects.
- [ ] If Docker/Compose behavior changed, I validated with `docker compose config --quiet`.
