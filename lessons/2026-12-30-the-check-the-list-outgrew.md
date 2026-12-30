# The check the list outgrew

**Date:** 2026-12-30
**Area:** `scripts/sitemap-ledger.mjs`, `scripts/lib/sitemap-ledger.mjs`, `.github/workflows/ratings.yml`

## What

- Three title pages answered 404 in two hours of traffic. TMDB had deleted all three, and two
  (`/tv-shows/281912`, `/tv-shows/104750`) were still in our sitemap.
- The daily job asked TMDB about 1,500 ids of each type. The workflow comment said "~44k ids, a
  full pass every ~15 days". The ledger had since grown to 69,789 films and 31,479 series, so a
  pass over the films took 47 days.
- TMDB publishes every valid id once a day
  (`files.tmdb.org/p/exports/movie_ids_MM_DD_YYYY.json.gz`, 29 MB; `tv_series_ids`, 5 MB). The job
  now holds the whole ledger against it (`--drop-deleted`) and asks the API only about the
  differences: 57 lookups instead of 6,000, and every title every day.
- First run: 101,721 titles checked, 48 deleted ones out (29 films, 19 series). Two films TMDB had
  restored came back (1423191, 1797381); `gone` had no way out before.
- The rotating cursor, the "newest 1,500" slice and the `probe` field are gone from the code and
  the ledger file.
- A missing or broken export skips only this check: the day's new titles and ratings are still
  saved and the run ends red.
- A deletion leaves within a day or two, not always the next day: the export is out at about 08:00
  UTC, and the commit reaches the site with the next deploy.
- People (1,559) and franchise pages (191) were checked too: all alive.

## Mistakes

- The slice was sized for the list of that day, and the number lived in a comment. On 2026-11-30 a
  deleted film slipped past the cursor, and the answer was a second slice for the newest ids. The
  pass length itself was not recomputed.
- The first version kept the rule "only a 404 drops a title" in the script, where no test could
  reach it, and threw away the day's new titles when the export failed. The review caught both.
- My first idea was the same patch again: scale the slice to the ledger, so 6,750 lookups a day.
  Looking for a list of valid ids first made the whole cursor unnecessary.

## What worked

- Asking "do we still advertise it?" for each unclassified 404 in `pnpm cf:health`, not only
  "does TMDB still have it?".
- Measuring the export against the API before using it: 7 of the 55 absent ids were live titles.
  Absence from the export is a question, not an answer.

## Rules

- A rotating check over a list that grows needs its pass length computed, not written in a comment.
  Better: look for a bulk source that answers for the whole list at once.
- An id missing from a TMDB export is dropped only after the API answers 404 for it.
- A removal list needs a way back.
