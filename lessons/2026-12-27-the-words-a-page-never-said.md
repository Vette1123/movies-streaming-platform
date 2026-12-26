# The words a page never said (2026-12-27)

## What

Every check was green (110/110 live SEO checks, 0 kills, 0 5xx, PostHog board
empty), so the work was what the pages do not say. Bing's page and query data was
compared with the text of the page each query landed on: 111 pages, 2,034 pairs.
Series pages were found by "chinese drama" (104 impressions), "cdrama" (84),
"how many episodes" (59) and release dates (49), and said none of them.

- `episodesAnswer` in `lib/seo-facts.ts` asks and answers "How many episodes are
  there?" from numbers the detail payload already carries. The prerendered prose
  and the Worker's crawler block both call it.
- The country a title comes from is in its first sentence ("a Chinese drama TV
  series (cdrama)"), with the full release date and the network. The short name
  is one optional field in `config/countries.json`.
- JSON-LD gained `countryOfOrigin`, and tail series gained the season and episode
  counts the baked pages already had.
- Year pages say "most popular films" / "TV shows", the words people type.
- 13 packages and pnpm 12.31.0.

No new TMDB request, no markup change, no `<title>` change (frozen until the
2027-01-16 re-check).

## Mistakes

- **A running series was published as ended.** `endDate` was set from
  `last_air_date`, which on a returning series is only its latest episode. The
  parity test compared the baked node with the tail node and never asked whether
  either was true. Found only by reading the builder while adding a field to it.
- **TMDB language codes went out as if they were ISO.** `cn` is TMDB's own code
  for Cantonese and `xx` is its code for none; both reached `inLanguage`.
- **The Worker called Chinese series "Mandarin".** It used the spoken language as
  an origin word. Correct, and nobody searches for it.
- **The first version named the wrong network.** It said Brooklyn Nine-Nine first
  aired on NBC: TMDB lists `[NBC, FOX]` and the first entry is not the premiere.
  2,050 green tests and my own read of five titles missed it; the finish reviewer
  found it by opening a title I had not. A network is named only when there is one.
- Worst-case data found two more untrue lines: a series due next week was "still
  returning", and one with no air date "has 8 episodes so far".
- **The comma in "15,762" shipped a CPU regression.** `toLocaleString` was the
  first locale call on the Worker's title path. Timed in Node, the first page went
  from 2ms to 24ms and every later one from 26 to 105 microseconds. All tests, the
  live checks and 0 kills were green; it showed only when old and new were timed
  side by side, after the deploy. Time what is added to the Worker before it ships.
- The question first carried the title, so a twenty-word title was printed twice
  in one paragraph.
- I nearly treated the UI gate as red tape for a text-only change. All three of
  the false or clumsy sentences above were found by the reviews it asks for.
- The first test for country of origin used the United States, which has no row in
  `config/countries.json`: that file drives the hub pages, so it lists only the
  countries that have one. American titles therefore name no country.

## What worked

- Diffing searches against page text. It gave a ranked list of missing words in
  one run, where reading the queries alone had looked finished.
- Rendering five real titles before the full suite: a bad sentence is obvious on
  Squid Game and invisible in a unit test.

## Rules

- When the checks are green, compare what people typed with what the page says.
- A parity test proves two copies agree, not that they are right. Assert the
  value for each state (running, ended, upcoming) as well.
- `last_air_date` is not an end date unless the status says ended or cancelled.
- Judge this change from 2027-01-24, by the same page and query comparison.
