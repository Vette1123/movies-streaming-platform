# The tools that answered about the wrong thing

## What

- `pnpm dev:stop` in a worktree said "nothing of ours was running" and left that worktree's server on
  port 3000. Run in main, it would have killed the same server as its own. It now asks
  Next's lock file, then who launched the server, and leaves it alone when neither says
  (`scripts/lib/dev-servers.mjs`).
- A probe's `Page.navigate` throws when the page does not open. `pnpm shots --routes collections`,
  with no slash, had opened nothing and graded two blank pages "fits".

## Mistakes

- I read "fits" twice and wrote "nothing overflows" before I opened the images. Both were black.
- I passed the route without its slash on purpose, because Git Bash turns `/collections` into a
  Windows path, and did not check what the script did with it.
- My first version read the command line of every process on the PC. PowerShell prints in the console
  code page, which turns a curly quote into a plain one after the JSON is escaped, so one quoted
  prompt in any program would have stopped `dev:stop` with a syntax error. The reviewer found it.
- That version also credited an orphaned wrangler to main, and I had pinned that guess in a test.

## What worked

- Opening the screenshots. The exit code and the verdict were both fine.
- Tracing the port to its parent process before killing anything: the command line named main's
  folder, and the server was the worktree's.

## Rules

- A worktree's `node_modules` is a link, so a process path never says which checkout it came from.
- A DevTools command reports failure in its reply. Read it, or the probe grades a blank page.
- Pass routes from PowerShell, never from Git Bash.
- Set `[Console]::OutputEncoding` to UTF-8 before parsing what PowerShell prints.
