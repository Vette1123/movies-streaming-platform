# hog 1.2.2 to 1.3.4

## What

The sourcemap upload already ran on `hog` through `@posthog/nextjs-config`. The lockfile moves it to 1.3.4, and the
`@posthog/cli` entry in `allowBuilds` is gone: that package is no longer in the tree.

## Mistakes

- The comment in `pnpm-workspace.yaml` still described the old CLI's postinstall weeks after it had left the lockfile.

## What worked

`pnpm update hog --depth 100 --lockfile-only` moved one transitive package and nothing else.

## Rules

- Check the lockfile before planning a migration: a plugin update may have done it already.
