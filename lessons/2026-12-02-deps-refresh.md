# Dependency refresh, 2026-12-02

## What

`pnpm update --latest` moved 14 packages (react-query, lucide-react, posthog-js, tailwind-merge, @posthog/nextjs-config, @types/node, oxfmt, oxlint, oxlint-tsgolint, postcss, vitest, wrangler, plus sharp and @types/react). typecheck, lint, format:check, 160 test files / 1421 tests and build:cf all green; a fresh frozen-lockfile install with --ignore-scripts printed Done.

## Mistakes

- `update --latest` left sharp and @types/react behind: both are pinned in `overrides` in pnpm-workspace.yaml, so the devDependency bumped but the override held the tree. They had to be bumped by hand in both places.
- oxlint 1.96 turned on `no-meaningless-void-operator`; four `void x` lines that silenced unused-var warnings failed `pnpm lint`. Looked like a dependency break, was a stricter rule.

## What worked

- Reading the override comment ("bump together with the sharp devDependency") before touching sharp.
- Replacing `void x` with the `_` prefix the oxlint config already ignores.

## Rules

- A refresh is not done until `pnpm outdated` is empty: overrides hide packages from `update --latest`.
- Unused param: `_name`. Unused rest sibling: `season: _season`. Never `void name`.

## Addendum: `video/` Dependabot alerts

`video/` is its own pnpm project, so the root refresh never touched it. Its lockfile still had `cross-spawn` <7.1.0 (critical) and `ws` <8.23.0 (high). Remotion went to 4.0.548, which fixed cross-spawn. `@remotion/renderer` pins `ws` 8.21.0 exactly, so `video/pnpm-workspace.yaml` overrides `ws@<8.23.0` to `^8.23.1`. Remove that override once Remotion lifts the pin.

- Mistake: treated "all deps latest" as one `pnpm outdated` at the root. Every `pnpm-lock.yaml` in the repo is its own refresh.
