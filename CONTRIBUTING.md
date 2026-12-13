# Contributing to Reely

Thanks for helping. Reely is a TMDB-powered movie and TV tracker (Next.js 16, React 19, TypeScript 7, Tailwind 4) shipped as a static export on Cloudflare Workers. Small, focused pull requests are the easiest to review and merge.

## Run it locally

You need Node.js (the version in `.nvmrc`) and [pnpm](https://pnpm.io) 12. Use pnpm only, never npm or yarn.

1. Fork and clone the repo.
2. `pnpm install`
3. `cp .env.sample .env.local` and fill in the required values (below).
4. `pnpm dev` and open <http://localhost:3000>.

Required values in `.env.local`. Everything else in `.env.sample` is optional and the app degrades without it.

| Variable                               | Value                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `TMDB_API_KEY`                         | TMDB v3 API key                                                                     |
| `TMDB_HEADER_KEY`                      | TMDB v4 "API Read Access Token"                                                     |
| `NEXT_PUBLIC_TMDB_BASEURL`             | `https://api.themoviedb.org/3/`                                                     |
| `NEXT_PUBLIC_BASE_URL`                 | `http://localhost:3000`                                                             |
| `NEXT_PUBLIC_STREAMING_MOVIES_API_URL` | any URL for local work; the player is not needed to browse, filter, search or track |

Get a free TMDB key: create an account at [themoviedb.org](https://www.themoviedb.org/signup), then open Settings > API ([direct link](https://www.themoviedb.org/settings/api)) and request a Developer key. Both the v3 key and the v4 read token are on that page.

Never commit `.env.local` or any key. Do not add streaming provider hosts to the repo.

## Project layout

| Path                                | What lives there                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------ |
| `app/`                              | Next.js App Router routes (one folder per page)                                |
| `components/`                       | React components, grouped by feature; `components/ui/` holds shared primitives |
| `lib/`                              | Pure helpers and logic; most unit tests target this folder                     |
| `hooks/`                            | React hooks                                                                    |
| `services/`                         | TMDB data access                                                               |
| `tests/`                            | Vitest tests (`*.test.ts`, node environment)                                   |
| `cloudflare/`, `db/`, `migrations/` | The Worker, D1 schema and migrations                                           |
| `scripts/`                          | Maintenance scripts, wired into `package.json`                                 |
| `docs/scripts.md`                   | Every pnpm script in one table: what it does and whether it needs secrets      |

`CLAUDE.md` and `.claude/rules/` describe the architecture and constraints in more depth (the free Cloudflare plan drives many choices). `FEATURES.md` lists what exists and what is deliberately deferred.

## Pick something to work on

1. Browse [good first issues](https://github.com/Vette1123/movies-streaming-platform/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22), or [help wanted](https://github.com/Vette1123/movies-streaming-platform/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) for bigger ones.
2. Comment "I'll take this" so two people do not do the same work. If an issue has had no activity for 7 days after someone claims it, it is free again.
3. Anything not in an issue (new feature, large refactor): open an issue first and wait for a yes.

## Before you open a PR

```bash
pnpm lint            # oxlint, type-aware
pnpm typecheck       # tsc on TypeScript 7
pnpm format          # oxfmt writes; `pnpm format:check` only verifies
pnpm test            # Vitest
```

`pnpm test:coverage` runs the same suite and prints a per-file coverage summary
for `lib/`, `hooks/` and `services/` — use it to pick an untested helper, not as
a target to hit. CI runs the four commands above on every PR. Notes:

- Style is enforced by the formatter: no semicolons, single quotes, 2 spaces. Do not hand-reorder imports.
- No nested ternaries. Extract a small pure helper.
- Logic changes need a test in `tests/`. Visual changes are checked in a browser and need no test: describe what you checked in the PR, with a screenshot if the UI changed.
- Avoid `pnpm build` for routine checks (about 40 seconds, needs the TMDB key). `pnpm dev` is enough.

## Commits and PRs

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org) (`commitlint.config.js` extends `@commitlint/config-conventional`): `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`.

```text
test: cover yearRange and isValidYear
```

One concern per PR. Fill in the PR template, link the issue with `Closes #123`, and keep the diff small. A maintainer reviews every PR; expect feedback within a few days.

## Reporting bugs and security issues

Use the bug template. For a security problem, do not open a public issue: use GitHub's "Report a vulnerability" under the Security tab.
