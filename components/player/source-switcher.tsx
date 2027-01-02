'use client'

import * as React from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ChevronDown,
  LogIn,
  Server,
  Sparkles,
} from 'lucide-react'

import {
  HAS_FALLBACK_SOURCE,
  REELY_SOURCE_ID,
  RICH_SOURCE,
} from '@/config/sources'
import { signInHref } from '@/lib/account'
import { trackPlayerFailed, trackSupportCtaClicked } from '@/lib/analytics'
import {
  mayHopAfterStall,
  rescueNoticeText,
  SILENT_REPORT_MS,
  silentIsFailure,
  silentNoticeText,
  stallNoticeText,
} from '@/lib/player-hop'
import { cn } from '@/lib/utils'
import { type StreamSourceControl } from '@/hooks/use-stream-source'
import {
  Popover,
  PopoverContent,
  PopoverHeading,
  PopoverRow,
  PopoverTrigger,
  type PopoverRowProps,
} from '@/components/ui/popover'

/**
 * The escape hatch when a stream will not start.
 *
 * A cross-origin iframe tells the page nothing — no error, no status, no way to
 * ask whether it worked. The only signal available is that `load` never fired,
 * so that is what this is built on: after a grace period with no frame painted,
 * move to the next provider once, automatically, and say so. One hop, never a
 * loop: if the second one is also silent the honest thing is a visible control
 * and an explanation, not an endless carousel of black rectangles.
 *
 * The control is always there while something is playing, because the failure
 * this cannot detect — a provider that loads a page and then plays nothing — is
 * common enough that "it loaded" is not the same as "it works".
 *
 * ONE CONTROL, NOT ONE PER SERVER. Every server used to be its own pill on the
 * bar. Three of them plus Settings is already wider than a phone, so the row
 * became a rail that scrolled — and a rail that scrolls hides something. On a
 * 412px phone the measured overflow was 77px, all of it eaten off the left
 * edge, which is where the house player sits: a supporter watching the player
 * they pay for saw a 40px sliver of magenta and three servers they were not
 * on. Before the rail it was `flex-wrap`, which was four rows of pills over the
 * picture. Both are the same mistake — sizing a control to the number of
 * providers configured.
 *
 * A trigger that names what is playing plus a list on tap is fixed-width by
 * construction: a sixth provider changes what is inside the panel and nothing
 * about the bar. It is also the control next door — Settings is a pill in this
 * same bar that opens a popover — so the two halves of the player's chrome now
 * work the same way instead of two ways.
 */

/**
 * How long to wait before deciding the provider is not coming.
 *
 * Long enough that a slow phone on cellular data is not thrown off a provider
 * that would have worked; short enough that nobody stares at a spinner deciding
 * the site is broken. The spinner is visible for this entire window, so the wait
 * never looks like nothing happening.
 */
const STALL_MS = 9000

/** The shell every state of this bar shares: one pill-shaped, glassy row. */
function Bar({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-black/75 p-1 text-xs shadow-[0_2px_12px_-2px_rgba(0,0,0,0.7)] backdrop-blur-md',
        className
      )}
    >
      {children}
    </div>
  )
}

/**
 * The one thing this component can actually detect, said plainly.
 *
 * A caption, not a pill. It wore the same rounded shape as the two buttons
 * under it, so viewers tapped the sentence and nothing happened (PostHog, Dec
 * 2026). Only what can be pressed is shaped like a button here.
 *
 * Always mounted, and empty until there is something to say: a screen reader
 * announces a change inside a status region, not one that arrives with its text.
 */
function StallNotice({ children }: { children: string | null }) {
  return (
    <span
      role="status"
      className={
        children
          ? 'inline-flex max-w-full items-center gap-1.5 rounded-sm bg-black/70 px-2 py-0.5 text-xs font-medium text-amber-200'
          : 'sr-only'
      }
    >
      {children ? (
        <>
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
          <span>{children}</span>
        </>
      ) : null}
    </span>
  )
}

/**
 * The house player's mark, and only on the gradient pill.
 *
 * Cut OUT of the gradient rather than painted on top of it: a badge carrying
 * the same three stops as the pill behind it is a lozenge you have to look
 * twice at. It is not repeated inside the list, where the row already carries
 * a different icon, a different name, a line of copy and a heading separating
 * it from the servers — a fifth signal there is decoration.
 */
function ProMark({ label = 'PRO' }: { label?: string }) {
  return (
    <span className="rounded-full bg-black/35 px-1.5 py-px text-[9px] leading-tight font-bold tracking-wider text-white/95">
      {label}
    </span>
  )
}

/** The house gradient, shared by the trigger and the trial offer. */
const HOUSE_GRADIENT =
  'bg-linear-to-r from-amber-500 via-rose-500 to-fuchsia-600 text-white ring-1 ring-white/25 ring-inset shadow-[0_1px_10px_-3px_rgba(244,63,94,0.55)]'

const PILL_FOCUS =
  'focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 focus-visible:outline-hidden'

/**
 * The offer that replaced "Supporters get backup servers".
 *
 * That line sold the wrong thing to the wrong people: backup servers are free
 * with an account, so it asked for money for what a sign-in gives away. What
 * support actually buys is the Reely Player, and the moment a free server has
 * just failed is the one moment showing it beats describing it - so this plays
 * the title on it, once a day, instead of linking to a page about it.
 */
function TrialOffer({
  status,
  onStart,
}: {
  status: 'available' | 'used'
  onStart: () => void
}) {
  if (status === 'available') {
    return (
      <button
        type="button"
        onClick={onStart}
        className={cn(
          'tap-target pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition-shadow hover:shadow-[0_2px_14px_-3px_rgba(244,63,94,0.8)]',
          HOUSE_GRADIENT,
          PILL_FOCUS
        )}
      >
        <Sparkles className="size-3.5 shrink-0" aria-hidden />
        Watch free on the Reely Player
      </button>
    )
  }
  return (
    <Link
      href="/support"
      onClick={() => trackSupportCtaClicked({ surface: 'player_stall' })}
      className={cn(
        'tap-target pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 font-semibold text-black transition-colors hover:bg-white/90',
        PILL_FOCUS
      )}
    >
      <Sparkles className="size-3.5 shrink-0" aria-hidden />
      Get the Reely Player on every title
    </Link>
  )
}

/**
 * Backup servers are free with an account - so that is how they are offered,
 * not sold. Shared by both anonymous remedies (a never-painted stall, and a
 * painted stream that plays nothing).
 */
function SignInServers() {
  return (
    <a
      href={signInHref(
        typeof window === 'undefined' ? undefined : window.location.pathname
      )}
      className={cn(
        'tap-target pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 font-medium text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/90',
        PILL_FOCUS
      )}
    >
      <LogIn className="size-3.5 shrink-0" aria-hidden />
      Sign in for more servers
    </a>
  )
}

/**
 * The trigger wears what is playing.
 *
 * On the house player it takes the signature gradient, so a supporter can tell
 * at a glance which surface they are on; on an embed it is a quiet glass pill
 * that does not compete with the picture underneath. Open state is carried by
 * light, never by a ring: `ring-2` draws OUTSIDE the border box and stood the
 * pill taller than the gear beside it, cropped by the bar's own padding.
 */
function triggerClass(onHouse: boolean, open: boolean): string {
  if (onHouse) {
    return cn(
      'relative isolate bg-linear-to-r from-amber-500 via-rose-500 to-fuchsia-600 font-semibold text-white shadow-[0_1px_10px_-3px_rgba(244,63,94,0.55)] ring-1 ring-white/25 ring-inset',
      open
        ? 'shadow-[0_2px_18px_-3px_rgba(244,63,94,0.95)] ring-white/55'
        : 'hover:shadow-[0_2px_14px_-3px_rgba(244,63,94,0.8)]'
    )
  }
  return cn(
    'font-medium text-white/90 hover:bg-white/15 hover:text-white',
    open && 'bg-white/15 text-white'
  )
}

/** The line above the picture: a dead end, a rescue under way, or nothing. */
function stallNotice(input: {
  dead: boolean
  rescuing: boolean
  hops: number
}): string | null {
  if (input.dead) return stallNoticeText(input.hops)
  return input.rescuing ? rescueNoticeText(input.hops) : null
}

/**
 * Today's trial, where there is one to offer. A spent one is named at a dead
 * end only: under a silent frame it would be a pill that leads nowhere.
 */
function trialOffer(
  status: 'available' | 'active' | 'used' | 'none',
  input: { reelyUp: boolean; dead: boolean }
): 'available' | 'used' | null {
  if (!input.reelyUp) return null
  if (status === 'available') return status
  return status === 'used' && input.dead ? status : null
}

/** What the house row says, by where this visitor stands with it. */
function houseSubtitleFor(
  status: 'available' | 'active' | 'used' | 'none',
  reelyUp = true
): string {
  // Said plainly rather than hidden: a supporter who pays for this player
  // should see that it is down, not wonder where it went.
  if (!reelyUp) return 'Temporarily unavailable. Playing from a server below'
  if (status === 'available') return 'Free on one title today'
  if (status === 'active') return 'Free today on this title'
  if (status === 'used') return 'Free again tomorrow. Support for every title'
  return 'Subtitles, quality and resume'
}

/**
 * What tapping the house row does: nothing while it is down (listed, marked
 * unavailable), a link to support once a free title is spent, otherwise the
 * switch itself.
 */
function houseRowAction(input: {
  reelyUp: boolean
  upsell: boolean
  pressed: boolean
  choose: () => void
}): Pick<PopoverRowProps, 'disabled' | 'href' | 'onClick' | 'pressed'> {
  if (!input.reelyUp) return { disabled: true }
  if (input.upsell) {
    return {
      href: '/support',
      onClick: () => trackSupportCtaClicked({ surface: 'server_menu' }),
    }
  }
  return { pressed: input.pressed, onClick: input.choose }
}

export function SourceSwitcher({
  control,
  loaded,
  progressing = false,
  trailing,
  className,
}: {
  control: StreamSourceControl
  /** Whether the frame has painted for the CURRENT src. */
  loaded: boolean
  /**
   * Whether the CURRENT src has produced any trusted playback signal (an
   * embed's own progress message). Only meaningful for the embed surface:
   * the house player reports readiness directly. `progressed` here is what
   * separates a dead or gated embed — which painted, and will never play —
   * from one that is merely waiting for its own play button.
   */
  progressing?: boolean
  /**
   * Pinned to the end of the bar — the player's own settings. It lives inside
   * this bar rather than beside it because a second floating pill next to the
   * server control reads as a second player, and because two independent bars
   * cannot agree on a height.
   */
  trailing?: React.ReactNode
  className?: string
}) {
  const { source, sources, select, next, advance } = control
  const [hops, setHops] = React.useState(0)
  // WHERE the last automatic hop went, until that server paints or stalls. An
  // id, like `stalledId`: a viewer who picks another server meanwhile must not
  // read that their own pick did not answer.
  const [rescueId, setRescueId] = React.useState<string | null>(null)
  if (loaded && rescueId) setRescueId(null)
  // WHICH provider went quiet, not a boolean: comparing it to the current one
  // both derives `stalled` and clears it on a switch, with no second effect
  // resetting a flag — which is the version that raced.
  const [stalledId, setStalledId] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)
  const hopped = React.useRef(0)
  // The last server that had this stream on screen (see mayHopAfterStall).
  const paintedId = React.useRef<string | null>(null)
  const currentId = source?.id ?? null

  React.useEffect(() => {
    if (loaded) {
      paintedId.current = currentId
      return
    }
    // Restarts on a switch, so a new provider gets the full window rather than
    // inheriting the last one's expired clock.
    const timer = setTimeout(() => {
      setStalledId(currentId)
      if (currentId)
        trackPlayerFailed({
          source: currentId,
          reason: 'stall',
          hops: hopped.current,
        })
      // The automatic hop (MAX_STALL_HOPS). The count is a ref because it has
      // to be read and written in the same tick as the call it protects — a
      // state read here would still hold the previous value and hop too often.
      const hop = mayHopAfterStall({
        hops: hopped.current,
        hasNext: next !== null,
        painted: paintedId.current !== null && paintedId.current === currentId,
      })
      setRescueId(hop && next ? next.id : null)
      if (!hop) return
      hopped.current += 1
      setHops(hopped.current)
      advance()
    }, STALL_MS)
    return () => clearTimeout(timer)
  }, [advance, currentId, loaded, next])

  const stalled = !loaded && stalledId !== null && stalledId === currentId
  const showWarning = stalled && !loaded
  const notice = stallNotice({
    dead: showWarning,
    rescuing: rescueId !== null && rescueId === currentId,
    hops,
  })

  // The OTHER failure: the frame painted and plays nothing. An embed that
  // publishes progress proves itself within this window; one that never does
  // is offered a way out — visibly, and for the anonymous visitor only, who
  // otherwise sits on a black or gated rectangle with no control at all. There
  // is deliberately NO hop on this signal: a working embed waiting for its own
  // play button (autoplay blocked, sound policy) is indistinguishable from a
  // dead one out here, so moving somebody off it would break streams that
  // were about to work. The offer clears itself the moment playback starts.
  const [silentId, setSilentId] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!loaded || progressing) return
    const offer = setTimeout(() => setSilentId(currentId), STALL_MS)
    // The report waits longer than the offer (silentIsFailure): progress
    // arriving in between clears both timers through this effect's cleanup.
    const report = setTimeout(() => {
      const visible = document.visibilityState === 'visible'
      if (currentId && silentIsFailure({ waitedMs: SILENT_REPORT_MS, visible }))
        trackPlayerFailed({ source: currentId, reason: 'silent' })
    }, SILENT_REPORT_MS)
    return () => {
      clearTimeout(offer)
      clearTimeout(report)
    }
  }, [currentId, loaded, progressing])

  const silent =
    loaded && !progressing && silentId !== null && silentId === currentId

  // Nothing to offer at all — a deployment with one server configured. The
  // settings control, if there is one, still has to reach the screen.
  if (!HAS_FALLBACK_SOURCE) {
    if (!trailing) return null
    return (
      <div className={cn('flex justify-center', className)}>
        <Bar>{trailing}</Bar>
      </div>
    )
  }

  // Not supporting. Silent while the stream plays — the player is unchanged for
  // them and a permanent advert over a working video would be obnoxious. The
  // moment it stalls is the one moment the offer is genuinely useful, and it is
  // the most honest place on the site to make it: this is the problem, and that
  // is what fixes it.
  const trial = control.trial
  const onTrial = trial.status === 'active' && source.id === REELY_SOURCE_ID

  if (!control.canSwitch) {
    // Watching today's free title: say what this is and what it costs to keep,
    // once, in the band above the picture rather than over it.
    if (onTrial) {
      return (
        <div className={cn('flex justify-center px-4 text-xs', className)}>
          <Bar>
            {/* One link, badge included: the badge is shaped like a button, and
                as a bare span it drew dead clicks (PostHog, 2026-11). */}
            <Link
              href="/support"
              onClick={() =>
                trackSupportCtaClicked({ surface: 'player_trial' })
              }
              className={cn(
                'group tap-target inline-flex h-8 items-center gap-1 rounded-full font-medium whitespace-nowrap text-white/90 hover:text-white',
                PILL_FOCUS
              )}
            >
              <span
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-semibold',
                  HOUSE_GRADIENT
                )}
              >
                <Sparkles className="size-3.5 shrink-0" aria-hidden />
                Reely Player
                <ProMark label="FREE TODAY" />
              </span>
              <span className="inline-flex h-8 items-center rounded-full px-3 group-hover:bg-white/15">
                {/* Two pills share the bar, and 320px has no room for the long one. */}
                <span className="sm:hidden">Unlock all</span>
                <span className="max-sm:hidden">Unlock every title</span>
              </span>
            </Link>
          </Bar>
        </div>
      )
    }
    // `silent`: painted but playing nothing, with no account to switch servers
    // from, so today's trial is the only way out and this is where it shows. No
    // hop behind it (see the silence clock); the pills clear themselves the
    // moment the embed starts playing.
    const offer = trialOffer(trial.status, {
      reelyUp: control.reelyUp,
      dead: showWarning,
    })
    return (
      <div
        className={cn(
          'flex flex-col items-center gap-1.5 px-4 text-xs',
          className
        )}
      >
        <StallNotice>{silent ? silentNoticeText() : notice}</StallNotice>
        {showWarning || silent ? (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {offer ? <TrialOffer status={offer} onStart={trial.start} /> : null}
            {showWarning || !offer ? <SignInServers /> : null}
          </div>
        ) : null}
      </div>
    )
  }

  // The house player is not "another server" — it is the product, so it leads
  // the list on its own rather than sitting in a run of Server N. Found by id
  // rather than taken from position 0: the order the tier hands us is a fact
  // about entitlement, not something this list should depend on.
  // Supporters have the player in their list. A free account sees it too, as
  // today's trial (or, once spent, as the way to keep it) - the row that makes
  // the case for support by being the thing support buys.
  const house =
    sources.find((entry) => entry.id === REELY_SOURCE_ID) ??
    (trial.status === 'none' ? undefined : (RICH_SOURCE ?? undefined))
  const embeds = sources.filter((entry) => entry.id !== REELY_SOURCE_ID)
  const onHouse = source.id === REELY_SOURCE_ID
  const TriggerIcon = onHouse ? Sparkles : Server
  const houseSubtitle = houseSubtitleFor(trial.status, control.reelyUp)

  return (
    <div
      className={cn(
        'flex flex-col items-center gap-1.5 px-4 text-xs',
        className
      )}
    >
      <StallNotice>{notice}</StallNotice>
      {showWarning &&
      !onHouse &&
      control.reelyUp &&
      trial.status === 'available' ? (
        <TrialOffer status="available" onStart={trial.start} />
      ) : null}

      <Bar>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              // Named rather than left to the visible label alone: "Server 2"
              // on its own says nothing about what the control does, and it is
              // the whole accessible name of the only way off a dead stream.
              aria-label={`Streaming server: ${source.label}`}
              className={cn(
                'tap-target inline-flex h-8 min-w-0 items-center gap-1.5 rounded-full px-3 whitespace-nowrap transition-[color,background-color,border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 focus-visible:outline-hidden',
                triggerClass(onHouse, open)
              )}
            >
              {onHouse ? (
                // The top-edge highlight every physical control has and no flat
                // gradient does. Inside the pill, above the gradient, below the
                // label — the cheapest thing that separates a button from a
                // coloured rectangle.
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-linear-to-b from-white/30 to-transparent to-45%"
                />
              ) : null}
              <TriggerIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{source.label}</span>
              {onHouse ? (
                <ProMark label={onTrial ? 'FREE TODAY' : 'PRO'} />
              ) : null}
              <ChevronDown
                aria-hidden
                className={cn(
                  'size-3.5 shrink-0 opacity-70 transition-transform',
                  open && 'rotate-180'
                )}
              />
            </button>
          </PopoverTrigger>

          {/* Opens downward over the picture, because the trigger sits in a bar
              pinned to the top of the frame and there is nothing above it but
              the page header. Never wider than the phone it is on. */}
          <PopoverContent
            align="center"
            side="bottom"
            sideOffset={8}
            className="z-60 w-[min(20rem,calc(100vw-2rem))] p-1.5"
          >
            <div role="group" aria-label="Streaming server">
              {house ? (
                <>
                  <PopoverRow
                    Icon={Sparkles}
                    iconClassName="text-fuchsia-400"
                    title={house.label}
                    subtitle={houseSubtitle}
                    {...houseRowAction({
                      reelyUp: control.reelyUp,
                      upsell: trial.status === 'used' && !onHouse,
                      pressed: house.id === source.id,
                      choose: () => select(house.id),
                    })}
                  />
                  <PopoverHeading>Other servers</PopoverHeading>
                </>
              ) : null}

              {embeds.map((entry) => (
                <PopoverRow
                  key={entry.id}
                  Icon={Server}
                  title={entry.label}
                  pressed={entry.id === source.id}
                  onClick={() => select(entry.id)}
                />
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {trailing ? (
          <>
            <span aria-hidden className="h-4 w-px shrink-0 bg-white/15" />
            {trailing}
          </>
        ) : null}
      </Bar>
    </div>
  )
}
