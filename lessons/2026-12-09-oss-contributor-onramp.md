# Contributor on-ramp for the public repo

## What

Made the repo ready for outside contributors: `CONTRIBUTING.md`, issue and PR templates, `good first issue` / `help wanted` issues derived from the code, repo topics, a README Contributing section, and `pnpm oss:stats` to measure progress against the Claude for Open Source bar (20 external contributors with merged PRs, 100 external PRs in 12 months).

## Mistakes

- Assumed the codebase had TODO/FIXME comments to mine for issues. It has none (zero hits). Issues had to come from untested pure helpers in `lib/`, a spinner `aria-hidden` audit and docs drift.
- The README and tooling table still named ESLint and Prettier after the move to oxlint and oxfmt; a contributor following the README would have hunted for configs that do not exist.
- Ran `python -` in a heredoc on Windows for a README edit; it hung for the full timeout. Use a small `node` script file instead.
- `gh issue create` runs at roughly 30 seconds per call on this machine, so a batch of 16 takes minutes; run it detached and watch the count.

## What worked

- Scanning for `lib/*.ts` modules that no test imports gave a list of well-scoped, self-contained test issues.
- Checking existing labels first: `good first issue` and `help wanted` already existed.
- `oss:stats` reads only `gh`, so it works anywhere the owner is logged in; traffic counts show `n/a` without push access.

## Rules

- A contributor issue names the file, the cases to cover, acceptance criteria and the exact command to run.
- Keep docs in step with tooling: when a tool is replaced, grep the README and FEATURES.md for its old name in the same PR.
- Re-run `pnpm oss:stats` monthly; the number to move is unique external contributors with merged PRs.
