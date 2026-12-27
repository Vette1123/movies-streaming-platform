import { Metadata } from 'next'
import Link from 'next/link'
import { Check, Minus } from 'lucide-react'

import { siteConfig } from '@/config/site'
import { DEFAULT_SHARE_IMAGE } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { PageBreadcrumb } from '@/lib/structured-data'
import { TV_APK_PATH } from '@/lib/tv-mode'
import { buttonVariants } from '@/components/ui/button'
import { TvDownload } from '@/components/support/tv-download'
import { TvLinkPreview } from '@/components/support/tv-link-preview'

const TITLE = `${siteConfig.name} on your TV`
const DESCRIPTION =
  'Install the free Reely app on your Android TV, Google TV, Fire TV or IPTV box, then browse, search and play movies and TV shows with just your TV remote.'

const APK_URL = `https://www.reely.space${TV_APK_PATH}`

export const metadata: Metadata = withSiteSocial({
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/tv' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${siteConfig.websiteURL}/tv`,
    type: 'website',
    images: DEFAULT_SHARE_IMAGE,
  },
})

const STEPS = [
  {
    title: 'Allow the install',
    body: 'On the TV, open Settings > Security and allow Unknown sources for Downloader, or for whichever app opens the APK.',
  },
  {
    title: 'Download the app',
    body: 'Install Downloader from your TV app store, open it and enter reely.space/tv. On a TV with a browser, open that address there and pick the APK.',
  },
  {
    title: 'Install and open it',
    body: 'Select the downloaded file, choose Install, then open Reely from the apps row. Android TV, Google TV and Fire TV give it its own banner.',
  },
  {
    title: 'Get your code',
    body: 'In Reely, open the account page and press Continue with Google. The app shows a short code instead of sending you to a browser. Linking is a supporter feature; browsing, search and play work without it.',
  },
] as const

const WORKS = [
  'Popular movies and shows, search, filters, seasons and episodes',
  'The Reely Player, full screen, driven by the remote',
  'D-pad, OK and Back: Back leaves the player first, then the page',
  'Your library, watchlist and watch history follow the account you link',
  'Launches from the Android TV, Google TV and Fire TV app rows',
] as const

const NOT_YET = [
  'Voice search with the remote microphone',
  'Automatic updates: install a newer APK from this page',
  'Casting from a phone',
] as const

export default function TvPage() {
  return (
    <div className="container max-w-(--breakpoint-lg) space-y-16 py-24 lg:pt-28">
      <PageBreadcrumb name="TV app" url="/tv" />
      <section className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
        <div className="min-w-0 space-y-6">
          <h1 className="text-4xl font-bold tracking-tighter text-balance md:text-5xl">
            {TITLE}
          </h1>
          <p className="max-w-[46ch] text-lg leading-relaxed text-pretty text-muted-foreground">
            {DESCRIPTION}
          </p>
          <div className="space-y-2.5">
            <TvDownload
              href={TV_APK_PATH}
              label="Download the app"
              action="download_apk"
            />
            <p className="text-sm wrap-anywhere text-muted-foreground">
              {APK_URL}
            </p>
          </div>
        </div>
        <TvLinkPreview />
      </section>

      <section>
        <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
          Five steps, then just the remote
        </h2>
        <ol className="mt-8 grid gap-8 border-t border-border/70 pt-8 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map(({ title, body }, index) => (
            <li key={title}>
              <Step number={index + 1} title={title}>
                {body}
              </Step>
            </li>
          ))}
          <li>
            <Step number={STEPS.length + 1} title="Enter it on your phone">
              On your phone, open{' '}
              <Link
                href="/link"
                className="text-foreground underline underline-offset-4"
              >
                reely.space/link
              </Link>
              , sign in with the supporter account you want on the TV, and type
              the code. The TV picks it up in a few seconds.
            </Step>
          </li>
        </ol>
      </section>

      <section className="grid gap-10 sm:grid-cols-2 lg:gap-16">
        <FactList title="What it does" Icon={Check} items={WORKS} />
        <FactList title="Not in this version" Icon={Minus} items={NOT_YET} />
      </section>

      <section className="space-y-4 border-t border-border/70 pt-10">
        <h2 className="text-2xl font-bold tracking-tight">Before you start</h2>
        <p className="max-w-[62ch] leading-relaxed text-muted-foreground">
          Android 7 or newer: that covers Android TV, Google TV, Fire TV devices
          running Fire OS, and most IPTV boxes that run Android. Newer Vega OS
          Fire TV sticks cannot install Android APKs. The app opens reely.space,
          so the TV needs a working internet connection. Without signing in you
          can still browse, search and play free; linking the TV to your account
          is a supporter feature, as it is on Kodi. The link lasts 90 days, then
          the TV asks for a new code.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/kodi"
            className={buttonVariants({ size: 'lg', variant: 'outline' })}
          >
            Use the Kodi add-on
          </Link>
          <Link
            href="/support"
            className={buttonVariants({ size: 'lg', variant: 'outline' })}
          >
            See what supporters get
          </Link>
        </div>
      </section>
    </div>
  )
}

function Step({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <>
      <span className="font-mono text-4xl leading-none font-semibold text-primary/40 tabular-nums">
        {number}
      </span>
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {children}
      </p>
    </>
  )
}

function FactList({
  title,
  Icon,
  items,
}: {
  title: string
  Icon: React.ComponentType<{ className?: string }>
  items: readonly string[]
}) {
  return (
    <div>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="text-sm leading-relaxed">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
