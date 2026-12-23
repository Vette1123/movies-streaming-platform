import {
  BadgeCheck,
  BellRing,
  Bookmark,
  CalendarDays,
  EyeOff,
  Hourglass,
  ListMusic,
  ListVideo,
  MessageSquare,
  MonitorPlay,
  Palette,
  RefreshCw,
  Sparkles,
  Star,
  ThumbsDown,
  Tv,
  Upload,
  UserRound,
  Wand2,
} from 'lucide-react'

import { SUPPORT_EMAIL } from '@/config/support'

/**
 * Every supporter feature, written once.
 *
 * It lived inline in app/support/page.tsx, which meant the page that SELLS the
 * features and the panel a supporter sees after paying described them from two
 * different lists — and the second one had drifted into a single run-on
 * sentence that named nine of the thirteen. A supporter checking what they get
 * was reading a worse description than the stranger deciding whether to buy.
 *
 * Ordered by what actually decides the purchase, not by when it was built.
 */
export interface SupportFeature {
  Icon: React.ComponentType<{ className?: string }>
  /** Sentence-shaped, because it is the claim, not a category label. */
  title: string
  body: string
  /** One line, for the supporter checklist where the body is too much. */
  short: string
  /** Where to act on it, for a feature that needs setting up. */
  link?: { href: string; label: string }
}

/** A run of features under one heading, so a long list can be scanned. */
export interface SupportFeatureGroup {
  title: string
  features: SupportFeature[]
}

/**
 * The three that carry the page.
 *
 * Separate from the rest because the layout treats them differently, not
 * because they are worth more: these are the ones somebody who has never paid
 * can understand from the title alone, so they get the room to be shown rather
 * than listed.
 */
export const FLAGSHIP_FEATURES: SupportFeature[] = [
  {
    Icon: Sparkles,
    title: 'The Reely Player',
    short:
      'Our own player on every title — faster starts, resume, subtitles in your language',
    body: 'A player Reely builds and runs itself, instead of borrowing someone else’s. It starts faster than the embed servers, picks up where you stopped — even mid-episode, on another device — and pulls real subtitles onto titles that ship with none: Arabic, English, French, Turkish and more, sized the way you like. Set your language once and every title you open already has it on.',
  },
  {
    Icon: EyeOff,
    title: 'No sponsors, anywhere',
    short: 'Every sponsor card on every page, gone',
    body: 'Everyone else sees a sponsor card on the homepage, under every film and episode, and on nearly every page between. You see none of them, on any device you sign in on. Just the films.',
  },
  {
    Icon: RefreshCw,
    title: 'One library, every screen, forever',
    short: 'Library, history and episodes synced across every device',
    body: 'Saved titles, watch history and every episode you have ticked off, kept in step across your phone, your laptop and the browser on the TV — within seconds, in both directions, without a sync button. Start something in bed, finish it at your desk. Clear your browser, lose your phone, buy a new laptop: sign in and it is all still there, exactly as you left it.',
  },
  {
    Icon: ListVideo,
    title: 'Never ask “which episode was I on”',
    short: 'A Next Up row that knows the exact episode you are on',
    body: 'A row across the top of the homepage with every show you have going — the exact episode you are up to, how far through you are, one tap from playing. Worked out from the episodes you have already ticked off, so there is nothing to set up.',
  },
  {
    Icon: CalendarDays,
    title: 'Your watchlist, in your real calendar',
    short: 'A private calendar feed with a reminder the morning before',
    body: 'A private link Google Calendar, Apple Calendar or Outlook subscribes to once — then every dated episode and release day turns up in the calendar you already live in, with a reminder the morning before. Save a show tonight and next season’s premiere appears months from now.',
  },
]

/** Sold on its own band, because it is the one with a screen worth showing. */
export const TV_FEATURE: SupportFeature = {
  Icon: Tv,
  title: 'Reely on your TV, with the remote',
  short: 'An Android TV app and a Kodi add-on, linked once from your phone',
  body: 'Install the Reely app on an Android TV, Google TV, Fire TV or IPTV box, or run the Kodi add-on in Kodi 19 or newer. Browse with the remote, press play to open the Reely Player full screen, and link the TV once by typing a short code on your phone. Newer Vega OS Fire TV sticks cannot install Kodi or Android APKs.',
  link: { href: '/tv', label: 'Set up your TV' },
}

/** The promise under the list, on the pitch and in the supporter panel alike. */
export const FEATURE_PROMISE = {
  title: 'Ask for any feature and I will build it.',
  body: 'That is the deal for supporters. Tell me what Reely is missing and I will build it. There is no voting board and no roadmap to wait on: your mail comes straight to me.',
  action: 'Ask for a feature',
  mailSubject: 'Feature request',
} as const

const WHAT_NEXT: SupportFeature[] = [
  {
    Icon: Wand2,
    title: 'Suggestions that read your history',
    short: 'Recommendations built from what you actually finished',
    body: 'Not “more like the page you are on” — what to watch tonight, worked out from the last films and shows you actually finished, with everything already on your watchlist or in your history taken back out. Each one tells you which of your titles it came from.',
  },
  {
    Icon: BellRing,
    title: 'Told the day it lands',
    short: 'Notifications for new episodes and release days',
    body: 'A notification the day a new episode of something you follow is out, and the day a film you saved reaches its release date. No feed to check, no date to remember, nothing missed because it aired on a Tuesday.',
  },
  {
    Icon: MonitorPlay,
    title: 'The day it lands on a service you pay for',
    short: 'An alert when a saved title reaches a service in your country',
    body: 'Save a film that is not streaming anywhere yet, and hear about it the day it arrives on Netflix, Max, Disney+ or anything else with a subscription, in the country you picked. Rentals and purchases never count — a film has been rentable since release, and that is not news.',
  },
  {
    Icon: EyeOff,
    title: 'Stop reading the next episode’s title',
    short: 'Episode titles hidden until you have watched them',
    body: 'The season list sits directly under the player, and every episode title in it is a thing that has not happened to you yet. Hide the names of episodes you have not ticked off — they read as “Episode 4” until you watch them, with one tap to reveal any of them. It rides your account, so it is already on wherever you sign in.',
  },
  {
    Icon: ThumbsDown,
    title: 'Never shown the same thing you keep skipping',
    short: 'Dismiss a title and it stops appearing, on every device',
    body: 'One tap on any suggestion and it is gone from your recommendations and out of your browse results, everywhere you sign in. Everything you have dismissed stays listed in your account, with its poster, so a mis-tap on a phone is one tap to undo rather than a decision you can never find again.',
  },
  {
    Icon: Bookmark,
    title: 'The filter you keep rebuilding, saved once',
    short: 'Save a browse filter under a name and reopen it anywhere',
    body: 'Horror from the nineties, rated over 7, on the services you actually have — build it once, give it a name, and it is a single tap from the filter panel on every device you sign in on.',
  },
]

const YOUR_RECORD: SupportFeature[] = [
  {
    Icon: Hourglass,
    title: 'Hours watched, measured rather than guessed',
    short: 'Real runtimes behind your totals, not an average per episode',
    body: 'Everyone gets an estimate from an average film and an average episode. Supporters get the real runtime of every title, counted across every device — and the page tells you what share of it is exact rather than presenting a guess as a fact.',
  },
  {
    Icon: Star,
    title: 'Your own score, on everything',
    short: 'Rate anything out of ten, with a note, on every device',
    body: 'Rate anything out of ten and leave yourself a line about why. It sits with the title everywhere it appears and follows you to every device — so a watch history stops being a log and becomes something you can look back through.',
  },
  {
    Icon: Upload,
    title: 'Bring your Letterboxd or IMDb library with you',
    short: 'Letterboxd and IMDb CSV import, read on your own device',
    body: 'Years of ratings and a watchlist you have been adding to forever, read straight in from their CSV export and matched to real titles, with your scores carried onto the ten-point scale. The file is read on your own device and never uploaded.',
  },
]

const SHOW_IT_OFF: SupportFeature[] = [
  {
    Icon: UserRound,
    title: 'A page of your own',
    short: 'reely.space/u/you — your films, at one address you can send',
    body: 'One address — reely.space/u/your-name — with everything you have finished, the titles you rated highest and every list you published, under your name and your photo. It unfurls properly wherever you paste it, and a switch takes it down again. Your watchlist, your history and your email never appear on it.',
  },
  {
    Icon: ListMusic,
    title: 'Lists worth sharing',
    short: 'Publish lists as real links that unfurl with poster art',
    body: 'Build collections out of your own library, put a note and a score on anything worth one, then publish a list as a real link that unfurls with poster art wherever you paste it. Unpublish and it is gone; publish again and the same link works.',
  },
  {
    Icon: Sparkles,
    title: 'Your year, as a card worth posting',
    short: 'A shareable year card drawn on your own device',
    body: 'Hours watched, films finished, episodes ticked off, longest streak, busiest month — drawn into an image on your own device, ready for a story or a group chat. Counted across every device you use rather than whichever browser you happen to be in.',
  },
]

const THE_SMALL_PRINT: SupportFeature[] = [
  {
    Icon: Palette,
    title: 'Six accents and a denser layout',
    short: 'Six accent colours and a compact layout, saved to your account',
    body: 'Small, and the thing you will see every single session. It rides on your account, so every device you sign in on already looks the way you like it.',
  },
  {
    Icon: BadgeCheck,
    title: 'Never asked again',
    short: 'Every support prompt switched off, permanently',
    body: 'The moment support lands, Reely stops asking. No prompts, no banners, no reminders — the supporter badge goes on your account and the subject never comes up again.',
  },
  {
    Icon: MessageSquare,
    title: 'A direct line',
    short: `${SUPPORT_EMAIL} reaches one person, who answers it himself`,
    body: `Write to ${SUPPORT_EMAIL} about anything — a billing problem, a bug, or a feature you think should exist. It reaches one person and I answer it myself. Supporters are a short list, so this is a real promise rather than a nice sentence.`,
  },
]

/** Everything else, in the order it is worth reading. */
export const SUPPORT_FEATURE_GROUPS: SupportFeatureGroup[] = [
  { title: 'Always know what is next', features: WHAT_NEXT },
  { title: 'Everything you have watched, kept', features: YOUR_RECORD },
  { title: 'Worth showing people', features: SHOW_IT_OFF },
  { title: 'The small things that add up', features: THE_SMALL_PRINT },
]

/** The whole set, for the supporter's checklist of what they have. */
export const ALL_SUPPORT_FEATURE_GROUPS: SupportFeatureGroup[] = [
  { title: 'The big ones', features: [...FLAGSHIP_FEATURES, TV_FEATURE] },
  ...SUPPORT_FEATURE_GROUPS,
]

/** Derived, so "every feature" on the page cannot go stale against the list. */
export const SUPPORT_FEATURE_COUNT = ALL_SUPPORT_FEATURE_GROUPS.reduce(
  (total, group) => total + group.features.length,
  0
)
