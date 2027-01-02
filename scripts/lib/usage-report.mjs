// Pure halves of `pnpm posthog:usage` (tests/usage-report.test.ts).

/**
 * EVENT_AREA and FEATURE_AREA out of lib/analytics.ts, read as text: the
 * script must not need a TypeScript toolchain, and the analytics module is
 * the one source of truth (masareef's posthog-usage reads track.ts the same way).
 *
 * @param {string} source
 * @returns {{ eventArea: Record<string, string>, featureArea: Record<string, string> }}
 */
export function areaTables(source) {
  /** @param {string} name */
  const block = (name) => {
    const start = source.indexOf(`export const ${name} = {`)
    if (start === -1) throw new Error(`${name} not found in lib/analytics.ts`)
    const end = source.indexOf('}', start)
    /** @type {Record<string, string>} */
    const map = {}
    for (const match of source
      .slice(start, end)
      .matchAll(/^\s+([a-z_$]+): '([a-z]+)',/gm)) {
      map[match[1]] = match[2]
    }
    return map
  }
  return { eventArea: block('EVENT_AREA'), featureArea: block('FEATURE_AREA') }
}

/** The area an (event, feature) row reports under. */
export function areaOf(row, tables) {
  if (row.event === 'feature_used' && row.feature) {
    return tables.featureArea[row.feature] ?? 'discover'
  }
  return tables.eventArea[row.event] ?? null
}

/**
 * Reach per area as a share of active people, now vs the previous window.
 * Per-area people is the MAX over its events — a lower bound, because one
 * person using two events of an area is counted once either way.
 */
export function areaReach(rows, tables, active, activeBefore) {
  const areas = {}
  for (const row of rows) {
    const area = areaOf(row, tables)
    if (!area) continue
    const entry = (areas[area] ??= { area, people: 0, before: 0 })
    entry.people = Math.max(entry.people, Number(row.people) || 0)
    entry.before = Math.max(entry.before, Number(row.people_before) || 0)
  }
  return Object.values(areas)
    .map((entry) => ({
      ...entry,
      share: active ? entry.people / active : 0,
      share_before: activeBefore ? entry.before / activeBefore : 0,
    }))
    .sort((a, b) => b.people - a.people)
}

/** Events defined in EVENT_AREA that no human sent in the window. */
export function neverFired(rows, tables) {
  const seen = new Set(
    rows.filter((r) => Number(r.people) > 0).map((r) => r.event)
  )
  return Object.keys(tables.eventArea).filter((event) => !seen.has(event))
}

/**
 * How often a stream server failed, over the times it was LOADED: play presses
 * on it plus switches to it, the automatic hop after a stall included. Plays
 * alone made whichever server sits in the rescue slot look broken, because its
 * failures were counted and the viewers hopped onto it were not (vidlink "58%"
 * on 2026-11-17, vidfast "52%" on 2026-12-22, both healthy).
 *
 * Not a fault: a title the provider does not carry yet (a film still in
 * cinemas), and a silent frame, which is what a working embed waiting for its
 * own play button looks like from outside (lib/player-hop.ts silentIsFailure).
 * One load can fail more than once, hence the floor: never above 100%.
 */
export function serverFaults(source) {
  const faults =
    Number(source.failures) -
    Number(source.no_stream || 0) -
    Number(source.silent || 0)
  const arrivals = Number(source.plays) + Number(source.switched || 0)
  const loads = Math.max(arrivals, faults)
  return { faults, loads, rate: loads ? faults / loads : 0 }
}

/** One browser build on one screen, as the report prints it. */
export const fleetName = (row) =>
  `${row.os} ${row.browser} ${row.version}, screen ${row.screen}`

/** Fewer silent people than this is ordinary chance, not a farm. */
export const FLEET_MIN_PEOPLE = 12

/**
 * Groups of "people" that are one browser build on one screen and never pressed
 * anything. A real group this size has somebody in it who plays, clicks or
 * searches; a farm never does. Two farms counted as people from September and
 * November until 2027-01-02, because nothing here asked.
 *
 * @template {{ people: number | string, acted: number | string }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
export function silentFleets(rows) {
  return rows.filter(
    (row) => Number(row.people) >= FLEET_MIN_PEOPLE && Number(row.acted) === 0
  )
}

const pct = (n) => `${Math.round(n * 100)}%`

/**
 * Rule-of-thumb actions, ranked. Each one names the number that tripped it so
 * the line can be checked instead of trusted.
 */
export function whatToDo({
  reach,
  activation,
  player,
  support,
  rage,
  fleets = /** @type {any[]} */ ([]),
}) {
  const out = []
  // First, because every share below is divided by these people.
  for (const fleet of fleets) {
    out.push(
      `${fleet.people} "people" on ${fleetName(fleet)} never clicked, searched or played: probably one bot fleet, and it lowers every share in this report. Check it, then add a row to config/bot-fleets.json.`
    )
  }
  if (activation.new_people >= 20 && activation.rate < 0.25) {
    out.push(
      `Only ${pct(activation.rate)} of ${activation.new_people} new visitors played something — the landing → play path is the biggest lever (first_play).`
    )
  }
  for (const source of player) {
    const { faults, loads, rate } = serverFaults(source)
    if (faults >= 10 && rate > 0.3) {
      out.push(
        `Server "${source.source}" failed ${faults} times in ${loads} loads (${pct(rate)}) — check it with pnpm embed:probe or move it down the list.`
      )
    }
  }
  for (const area of reach) {
    // Latched once per browser, so its reach tracks the new-browser pool, not
    // the funnel. The activation-rate rule above measures that. And `health`
    // is failures (image fallbacks, security checks): it falling is good news.
    if (area.area === 'activation' || area.area === 'health') continue
    // A share also falls when more people arrive who came for something else:
    // Bing readers doubled the detail pages and "broke" home and browse, which
    // as many people used as before. A broken thing loses people too, and by
    // more than a week's noise (70 people against 53 is noise).
    if (area.people >= area.before * 0.7) continue
    if (area.share_before > 0.05 && area.share < area.share_before * 0.7) {
      out.push(
        `"${area.area}" reach fell from ${pct(area.share_before)} to ${pct(area.share)} of active people — something in it may have broken.`
      )
    }
  }
  if (support.cta >= 10 && support.checkout === 0) {
    out.push(
      `${support.cta} people clicked a support CTA and nobody started checkout — the /support page is losing them.`
    )
  }
  // People, not clicks: one person hammering a control is 30 clicks and one
  // anecdote (the /movies "hotspot" of 124 was two people).
  const hot = rage[0]
  if (hot && Number(hot.people) >= 5) {
    out.push(
      `Frustration hotspot: ${hot.route} — ${hot.people} people rage/dead-clicked (${hot.c} clicks); watch a replay there.`
    )
  }
  return out
}
