# Code-agent PR guidance — rfmedia-apps

Canonical agent rules live in [`CLAUDE.md`](../CLAUDE.md) (`AGENTS.md` is a symlink to it). Read it
before writing code. The PR essentials:

- **Title:** a Conventional Commit (`<type>[optional scope]: <description>`), validated by
  [`workflows/pr-title.yml`](workflows/pr-title.yml). Allowed types are listed in
  [`commitlint.config.cjs`](../commitlint.config.cjs). The title becomes the squash-merge commit
  subject verbatim.
- **No placeholder titles:** never use `[WIP]`, `[Draft]`, `Draft:`, `WIP:` or `Initial plan`. Use
  GitHub's native Draft PR status instead. Fix a rejected title in place with
  `gh pr edit <number> --title "<new-title>"`; do not open a replacement PR.
- **Body:** follow [`pull_request_template.md`](pull_request_template.md) and link the issue
  (`Closes #…`). Use only labels from [`labels.md`](labels.md).
- **Scope:** one logical change per PR.
- **Secrets:** never commit `.env` files, tokens or credentials.
