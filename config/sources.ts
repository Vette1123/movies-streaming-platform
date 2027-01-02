/**
 * Where a stream can come from, in the order worth trying.
 *
 * Reely had exactly one embed provider. That is fine right up until the moment
 * it is down or simply does not carry a title — and then the visitor gets a
 * black rectangle that never resolves, with nothing on screen to say the fault
 * is upstream.
 *
 * **No provider host appears in this repository or on screen.** Every base comes
 * from the environment, and the UI names them by their configured labels (the
 * env vars below) rather than by host. This repo is public, and a hard-coded
 * list of embed hosts is both a maintenance trap and free advertising for
 * someone else's ad revenue.
 *
 * What that does NOT buy is secrecy: the chosen URL is the `src` of a visible
 * iframe, so anyone who opens devtools reads it. The goal here is that the site
 * does not *publish* the list — not that a determined visitor cannot find one.
 *
 * Switching is a SIGNED-IN feature: anonymous visitors always get the default
 * server only, so an account is the price of choice. Supporters additionally
 * get our own player as their automatic default.
 */
import {
  STREAMING_MOVIES_API_QUERY,
  STREAMING_MOVIES_API_URL,
} from '@/lib/constants'

/**
 * The house player's stable key. Its playback does not go through `base` at
 * all — see components/player/reely-player.tsx — but it rides the same
 * source list, switcher and per-title memory as every embed.
 */
export const REELY_SOURCE_ID = 'reely'

export interface StreamSource {
  /** Stable key. Derived from the host, and never shown. */
  id: string
  /** What a visitor sees. Deliberately says nothing about who serves it. */
  label: string
  /** Origin of the embed, no trailing slash. */
  base: string
  /**
   * URL path templates. `{id}`, `{s}`, `{e}` are substituted; defaults match
   * the vidsrc family (`/movie/{id}`, `/tv/{id}/{s}/{e}`). Per-slot env vars
   * (NEXT_PUBLIC_STREAM_SOURCE_N_MOVIE_PATH / _TV_PATH) let providers with a
   * different shape join the same list.
   */
  paths?: { movie: string; tv: string }
  /**
   * Extra query string appended to every playback URL, from the paired
   * NEXT_PUBLIC_STREAM_SOURCE_N_QUERY env var. How a slot carries player
   * customisation (brand colors, autoplay) for providers that accept it.
   * Empty by default — never append junk to a provider whose URLs are signed.
   * Tokens carry this viewer's playback into a provider that takes them (see
   * fillTokens): `{start}` the synced resume second, `{sub}` the saved
   * subtitle language — `startAt={start}&ds_lang={sub}`.
   */
  query?: string
}

interface Slot {
  slot: number
  label: string
  base?: string
  query?: string
  moviePath?: string
  tvPath?: string
}

/**
 * Every embed slot, entirely from the environment. Labels default to
 * "Server N"; bases may be empty (the slot simply does not exist). Next
 * inlines `NEXT_PUBLIC_*` textually, so these must be read as whole
 * identifiers — `process.env[name]` in a loop resolves to nothing at build
 * time and every fallback would silently vanish.
 */
const SLOTS: Slot[] = [
  {
    slot: 1,
    label:
      process.env.NEXT_PUBLIC_STREAMING_MOVIES_API_LABEL?.trim() || 'Server 1',
    base: STREAMING_MOVIES_API_URL,
    query: STREAMING_MOVIES_API_QUERY,
    moviePath: process.env.NEXT_PUBLIC_STREAMING_MOVIES_API_MOVIE_PATH,
    tvPath: process.env.NEXT_PUBLIC_STREAMING_MOVIES_API_TV_PATH,
  },
  {
    slot: 2,
    label: process.env.NEXT_PUBLIC_STREAM_SOURCE_2_LABEL?.trim() || 'Server 2',
    base: process.env.NEXT_PUBLIC_STREAM_SOURCE_2,
    query: process.env.NEXT_PUBLIC_STREAM_SOURCE_2_QUERY,
    moviePath: process.env.NEXT_PUBLIC_STREAM_SOURCE_2_MOVIE_PATH,
    tvPath: process.env.NEXT_PUBLIC_STREAM_SOURCE_2_TV_PATH,
  },
  {
    slot: 3,
    label: process.env.NEXT_PUBLIC_STREAM_SOURCE_3_LABEL?.trim() || 'Server 3',
    base: process.env.NEXT_PUBLIC_STREAM_SOURCE_3,
    query: process.env.NEXT_PUBLIC_STREAM_SOURCE_3_QUERY,
    moviePath: process.env.NEXT_PUBLIC_STREAM_SOURCE_3_MOVIE_PATH,
    tvPath: process.env.NEXT_PUBLIC_STREAM_SOURCE_3_TV_PATH,
  },
  {
    slot: 4,
    label: process.env.NEXT_PUBLIC_STREAM_SOURCE_4_LABEL?.trim() || 'Server 4',
    base: process.env.NEXT_PUBLIC_STREAM_SOURCE_4,
    query: process.env.NEXT_PUBLIC_STREAM_SOURCE_4_QUERY,
    moviePath: process.env.NEXT_PUBLIC_STREAM_SOURCE_4_MOVIE_PATH,
    tvPath: process.env.NEXT_PUBLIC_STREAM_SOURCE_4_TV_PATH,
  },
  {
    slot: 5,
    label: process.env.NEXT_PUBLIC_STREAM_SOURCE_5_LABEL?.trim() || 'Server 5',
    base: process.env.NEXT_PUBLIC_STREAM_SOURCE_5,
    query: process.env.NEXT_PUBLIC_STREAM_SOURCE_5_QUERY,
    moviePath: process.env.NEXT_PUBLIC_STREAM_SOURCE_5_MOVIE_PATH,
    tvPath: process.env.NEXT_PUBLIC_STREAM_SOURCE_5_TV_PATH,
  },
]

/**
 * Which SLOT is the public default. Server 1 since 2026-10-30: PostHog showed
 * it stalling on 4% of plays against 13% for Server 2, and it takes the
 * resume/subtitle tokens. Overridable per deployment without touching code;
 * falls back to the first configured slot otherwise.
 */
const DEFAULT_SLOT = Number(
  process.env.NEXT_PUBLIC_STREAM_DEFAULT_SLOT?.trim() || '1'
)

const hostOf = (base: string): string => {
  try {
    return new URL(base).host
  } catch {
    // A malformed base is a configuration error, not a runtime one. Fall back to
    // something stable rather than throwing during module init and taking every
    // detail page with it.
    return base
  }
}

const trimBase = (base?: string): string =>
  base?.trim().replace(/\/$/, '') ?? ''

function buildSources(): StreamSource[] {
  const seen = new Set<string>()
  const built: StreamSource[] = []

  for (const slot of SLOTS) {
    const trimmed = trimBase(slot.base)
    if (!trimmed) continue
    const id = hostOf(trimmed)
    if (seen.has(id)) continue
    seen.add(id)
    const paths =
      slot.moviePath?.trim() && slot.tvPath?.trim()
        ? { movie: slot.moviePath.trim(), tv: slot.tvPath.trim() }
        : undefined
    built.push({
      id,
      label: slot.label,
      base: trimmed,
      ...(paths ? { paths } : {}),
      ...(slot.query?.trim() ? { query: slot.query.trim() } : {}),
    })
  }

  // Slot order, always. The default used to be sorted to the front, which
  // made a signed-in switcher read "Server 2, Server 1, Server 3" — the
  // default is picked by id below instead, never by position.
  return built
}

export const STREAM_SOURCES: StreamSource[] = buildSources()

/** The default slot's server, or the first configured one when it is empty. */
const DEFAULT_SOURCE: StreamSource = ((): StreamSource => {
  const base = trimBase(SLOTS.find((s) => s.slot === DEFAULT_SLOT)?.base)
  const id = base ? hostOf(base) : ''
  return STREAM_SOURCES.find((s) => s.id === id) ?? STREAM_SOURCES[0]
})()

export const DEFAULT_SOURCE_ID: string = DEFAULT_SOURCE?.id ?? ''

/** True only when there is somewhere else to go. The UI hides itself otherwise. */
export const HAS_FALLBACK_SOURCE = STREAM_SOURCES.length > 1

/**
 * The supporters-only surface: OUR OWN player, back by default for them.
 *
 * Enabled deployment-wide by NEXT_PUBLIC_PRO_TRIAL_SELFHOST=true. Deliberately
 * NOT part of STREAM_SOURCES: it never exists for visitors without an entitled
 * account, so the public journey is untouched down to the URL.
 *
 * It is our own player again as of 2026-09-06: controls, subtitle overlay,
 * quality picker, resume and progress, playing real HLS. For one day in
 * between it was the provider's own iframe, because the source it resolved
 * from closed both doors at once — the playlist token binds to the IP that
 * mints it, and the minting hops refuse our egress while sending no CORS
 * header to our origin, so neither our servers nor the visitor's browser could
 * produce one. That is still true of that provider and always will be.
 *
 * What changed is which provider the resolver walks. The one behind it now
 * answers our egress on every hop, and its bytes are relayed rather than
 * fetched by the browser, because its CDN allowlists player origins on the
 * segments while leaving playlists open to anyone. See
 * lessons/2026-09-06-the-door-was-open-on-a-different-house.md, and
 * lessons/2026-09-05-pro-player-egress-403.md for the day it was shut.
 */
const SELFHOST_TRIAL = process.env.NEXT_PUBLIC_PRO_TRIAL_SELFHOST === 'true'

export const RICH_SOURCE: StreamSource | null = SELFHOST_TRIAL
  ? {
      id: REELY_SOURCE_ID,
      label: 'Reely Beta',
      // Never fetched: every hero routes this id to ReelyPlayer before any
      // URL is built. The placeholder keeps StreamSource's shape honest — if
      // something DID try, .invalid fails fast instead of leaking a provider.
      base: 'https://reely-beta.invalid',
    }
  : null

/**
 * The list a given visitor may choose between.
 *
 * - Anonymous: the default server only. Choice costs an account.
 * - Signed-in free: every embed slot.
 * - Supporters: our player first, then every embed slot.
 *
 * Callers must treat the result as the validation set for stored source ids —
 * an id remembered under one tier has to resolve to nothing if the tier loses
 * access to it (lapsed support, signed out).
 */
export const visibleSourcesFor = (
  signedIn: boolean,
  pro: boolean
): StreamSource[] => {
  if (!signedIn) return DEFAULT_SOURCE ? [DEFAULT_SOURCE] : []
  if (pro && RICH_SOURCE) return [RICH_SOURCE, ...STREAM_SOURCES]
  return STREAM_SOURCES
}

/**
 * Where an automatic hop after a boot stall may land (MAX_STALL_HOPS of them).
 *
 * A stall is not a choice, so the rescue is not an account feature: anonymous
 * visitors hop along every embed slot too (65 of 67 stalls in Nov 2026 were
 * theirs, and they had no way off a dead default). Choosing, remembering and
 * the per-title memory stay behind the account (visibleSourcesFor). An
 * automatic hop saves nothing (isViewerChoice), so this list is never stored.
 */
export const rescueSourcesFor = (
  signedIn: boolean,
  pro: boolean
): StreamSource[] => (signedIn ? visibleSourcesFor(true, pro) : STREAM_SOURCES)

/**
 * Whether a source can play right now. Only the house player can be "down":
 * its relay is the one dependency the site can test (/api/stream/health, see
 * lib/pro/relay-health.ts). An embed's health is the stall detector's job.
 */
export const sourceUp = (id: string, reelyUp: boolean): boolean =>
  reelyUp || id !== REELY_SOURCE_ID

/**
 * Where an automatic hop may land, minus a house player that cannot play.
 * A rescue onto a dead source is a second dead frame.
 */
export const playableSources = (
  sources: StreamSource[],
  reelyUp: boolean
): StreamSource[] =>
  reelyUp ? sources : sources.filter((s) => sourceUp(s.id, false))

export const sourceById = (id: string | null | undefined): StreamSource =>
  STREAM_SOURCES.find((source) => source.id === id) ?? DEFAULT_SOURCE

/** Fill a slot's path template. Unknown tokens pass through untouched. */
const fillPath = (
  template: string,
  vars: { id: number; s?: number; e?: number }
): string =>
  template
    .replace('{id}', String(vars.id))
    .replace('{s}', String(vars.s ?? 1))
    .replace('{e}', String(vars.e ?? 1))

/** What an embed URL may carry for this viewer, through a slot's tokens. */
export interface EmbedTokens {
  /** `{start}`: the synced resume second. */
  start?: number | null
  /** `{sub}`: the saved subtitle language (ISO 639-1). */
  sub?: string | null
}

/** The film URL, honoring the source's path shape. */
export const movieStreamUrl = (
  source: StreamSource,
  id: number,
  tokens?: EmbedTokens | null
): string =>
  withSourceQuery(
    `${source.base}${(source.paths?.movie ?? '/movie/{id}').replace(
      '{id}',
      String(id)
    )}`,
    source,
    tokens
  )

/**
 * The episode URL, or the series root when no episode is named.
 *
 * A series ROOT normalizes to the first episode: providers used to pick one
 * themselves off /tv/{id}, but a URL that names the episode works on every
 * path shape on the list and cannot be second-guessed.
 */
export const seriesStreamUrl = (
  source: StreamSource,
  id: number,
  target?: { season: number; episode: number } | null,
  tokens?: EmbedTokens | null
): string => {
  const t = target ?? { season: 1, episode: 1 }
  const template = source.paths?.tv ?? '/tv/{id}/{s}/{e}'
  return withSourceQuery(
    `${source.base}${fillPath(template, { id, s: t.season, e: t.episode })}`,
    source,
    tokens
  )
}

/**
 * Each token's value for this viewer, or null when there is none to send.
 * A subtitle preference of 'off' sends nothing: the provider's own default
 * stands, which is what "no preference" has always meant on an embed.
 */
const TOKEN_VALUES: Record<string, (tokens: EmbedTokens) => string | null> = {
  '{start}': ({ start }) =>
    start && Number.isFinite(start) && start > 0
      ? String(Math.floor(start))
      : null,
  '{sub}': ({ sub }) =>
    sub && sub !== 'off' && /^[a-z]{2,3}$/.test(sub) ? sub : null,
}

/**
 * Fill a slot query's tokens with this viewer's playback.
 *
 * How an embed resumes where the last device stopped, and opens on the
 * subtitle language chosen anywhere in Reely: positions and prefs sync through
 * the account, but an embed keeps its own only in ITS storage, on the device
 * that played. A token with no value drops its whole `name=` pair, so a
 * provider never sees an empty or zero value it might read as an instruction.
 */
const fillTokens = (query: string, tokens: EmbedTokens): string =>
  query
    .split('&')
    .flatMap((pair) => {
      const token = Object.keys(TOKEN_VALUES).find((key) => pair.includes(key))
      if (!token) return [pair]
      const value = TOKEN_VALUES[token](tokens)
      return value === null ? [] : [pair.replace(token, value)]
    })
    .join('&')

/** Append the slot's configured query, if any. Never touches signed params. */
const withSourceQuery = (
  url: string,
  source: StreamSource,
  tokens?: EmbedTokens | null
): string => {
  const query = source.query ? fillTokens(source.query, tokens ?? {}) : ''
  return query ? `${url}${url.includes('?') ? '&' : '?'}${query}` : url
}

/**
 * Which source a visitor plays from, given everything known about their intent.
 *
 * Pure and here rather than inside the hook because the ORDER is the whole
 * feature and it is worth a test: the bug it fixes was supporters whose
 * Settings choice was skipped entirely, so the house player was the only thing
 * they could ever play.
 *
 *  1. what they switched to on THIS title,
 *  2. what they chose in Settings (`prefs.source`) — deliberate, cross-device,
 *  3. what they last switched to on this device (free accounts only: one switch
 *     should not move a supporter off the player they pay for),
 *  4. the tier default — our player for supporters, the default embed otherwise.
 *
 * Anything not in `sources` is ignored: a stored id survives a tier change, and
 * a lapsed supporter must not resolve to the player they no longer have.
 *
 * `reelyUp: false` (the relay is shut out, /api/stream/health) skips the house
 * player at every step: no memory, Settings choice or tier default may land a
 * play on a frame that cannot play. The memory is kept, not rewritten, so it
 * comes back by itself when the relay does.
 */
export const resolveSourceId = (input: {
  sources: StreamSource[]
  remembered?: string | null
  accountSource?: string | null
  devicePreference?: string | null
  pro: boolean
  reelyUp?: boolean
}): string => {
  const reelyUp = input.reelyUp !== false
  const has = (id?: string | null): id is string =>
    !!id &&
    sourceUp(id, reelyUp) &&
    input.sources.some((entry) => entry.id === id)

  if (has(input.remembered)) return input.remembered
  if (has(input.accountSource)) return input.accountSource
  if (!input.pro && has(input.devicePreference)) return input.devicePreference
  if (input.pro && RICH_SOURCE && reelyUp) return RICH_SOURCE.id
  return DEFAULT_SOURCE_ID
}
