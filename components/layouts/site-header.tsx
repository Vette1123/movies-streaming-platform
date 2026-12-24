'use client'

import dynamic from 'next/dynamic'
import { Heart } from 'lucide-react'

import { siteConfig } from '@/config/site'
import { COMPANION_APPS, EXTERNAL_LINKS, openStoreListing } from '@/lib/apps'
import { cn } from '@/lib/utils'
import { useNavbarScrollOverlay } from '@/hooks/use-scroll-overlay'
import { buttonVariants } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverHeading,
  PopoverRow,
  PopoverTrigger,
} from '@/components/ui/popover'
import { AccountControl } from '@/components/account/account-control'
import { APP_ICONS } from '@/components/companion-app-icon'
import { Icons } from '@/components/icons'
import { BrandLogo, MainNav } from '@/components/layouts/main-nav'
import { MobileNav } from '@/components/layouts/mobile-nav'
import { SupportLink } from '@/components/support/support-link'

// The command palette (cmdk + avatar + debounce + the search server-action, ~645
// lines) sits in the root layout, so it used to ship in the first-load JS of
// every page even though it's closed until the user hits ⌘K or the search box.
// Load it on the client only, as its own chunk. The loading placeholder matches
// the trigger button's footprint so there's no layout shift while it resolves.
const CommandMenu = dynamic(
  () => import('@/components/command-menu').then((m) => m.CommandMenu),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden
        // Widths must track the real trigger in command-menu.tsx, or the swap
        // shifts the header. Not wider at xl: that is where the full menu
        // appears, and the two overlapped at 1280px.
        className="h-9 w-full animate-pulse rounded-md border bg-muted/40 md:w-44 min-[85rem]:w-52 2xl:w-64"
      />
    ),
  }
)

export function SiteHeader() {
  const { isShowNavBackground } = useNavbarScrollOverlay()
  return (
    <header
      className={cn(
        'site-header fixed inset-x-0 top-0 z-40 w-full transition duration-200',
        {
          // The tint is 80% opaque, so with no blur the page reads straight
          // through the nav labels while scrolling — backdrop copy collided
          // with the links on every detail page. The blur is what makes a
          // translucent bar legible; the tint alone is not enough.
          'bg-background/80 backdrop-blur-md': isShowNavBackground,
        }
      )}
    >
      {/* gap-2 on the narrowest phones: the support heart lives in this row at
          every width now, and at 360px the three px a gap-3 costs came out of
          the search box's label. */}
      <div className="container flex h-16 max-w-(--breakpoint-2xl) items-center gap-2 sm:justify-between sm:gap-3 xl:gap-6">
        <MobileNav items={siteConfig.mainNav} />
        <BrandLogo />
        <MainNav items={siteConfig.mainNav} />
        {/* min-w-0 so this cluster is the side that gives when space runs out —
            without it a flex item refuses to shrink below its content and the
            nav is what buckles, which is how the labels ended up on two lines. */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <div className="w-full min-w-0 flex-1 md:w-auto md:flex-none">
            <CommandMenu />
          </div>
          {/* Outside the `md:flex` nav below, deliberately. On a phone the only
              routes to the plans were the drawer and the footer — one behind a
              hamburger and a scroll, the other at the very bottom of every page.
              This is the one control on the site that has to be a single tap
              from anywhere, so it sits in the always-visible cluster.

              Shown to supporters too, and pointing at the same page: for them it
              is where the plan is managed. Rendering it unconditionally is also
              what keeps the icon row from shifting sideways once the browser
              works out who is looking.

              Under 17.5rem (a phone at 200% zoom) the search box lay on top of
              it, so there it goes: the drawer and the footer still have it. */}
          <SupportLink
            surface="header"
            aria-label="Support Reely"
            className={cn(
              buttonVariants({ size: 'icon', variant: 'ghost' }),
              'shrink-0 text-primary hover:text-primary max-[17.5rem]:hidden'
            )}
          >
            <Heart className="size-5" />
          </SupportLink>
          <nav className="hidden shrink-0 items-center gap-1 md:flex">
            <Popover>
              <PopoverTrigger
                aria-label="Our apps"
                className={cn(
                  buttonVariants({ size: 'icon', variant: 'ghost' }),
                  'w-auto px-1.5'
                )}
              >
                {/* The three real icons, overlapped, where a generic phone
                    glyph was (same as the Social Downloader footer): the apps
                    are recognisable before the menu opens. 20px each: at 16px
                    under the overlap they read as dots. The ring in the page
                    colour cuts each icon from the one beneath it. */}
                <span className="flex -space-x-1.5" aria-hidden>
                  {COMPANION_APPS.map((app) => {
                    const Icon = APP_ICONS[app.slug]
                    return (
                      <Icon
                        key={app.slug}
                        className="size-5 ring-2 ring-background"
                      />
                    )
                  })}
                </span>
                <span className="sr-only">Our apps</span>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-2">
                <PopoverHeading>Our apps</PopoverHeading>
                {COMPANION_APPS.map((app) => (
                  <PopoverRow
                    key={app.slug}
                    Icon={APP_ICONS[app.slug]}
                    iconClassName="size-9"
                    title={app.name}
                    subtitle={app.tagline}
                    onClick={() => openStoreListing(app)}
                  />
                ))}
              </PopoverContent>
            </Popover>
            {/* GitHub, X, portfolio and the Pro email link used to be four separate
                icon buttons out here. Five buttons plus a 16rem search plus six
                nav labels does not fit the 1400px container, so they live
                behind one trigger — same links, a fifth of the width, and the
                list is the one the drawer already renders. */}
            <Popover>
              <PopoverTrigger
                aria-label="Links"
                className={buttonVariants({ size: 'icon', variant: 'ghost' })}
              >
                <Icons.moreHorizontal className="size-5" />
                <span className="sr-only">Links</span>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-2">
                <PopoverHeading>Links</PopoverHeading>
                {EXTERNAL_LINKS.map((link) => (
                  <PopoverRow
                    key={link.label}
                    Icon={Icons[link.icon]}
                    iconClassName={link.iconClassName}
                    title={link.label}
                    href={link.href}
                    external
                  />
                ))}
              </PopoverContent>
            </Popover>
          </nav>
          {/* Outside the `md:flex` nav on purpose: the two popovers above are
              desktop conveniences, but signing in is the one control that has to
              be reachable on a phone, where most of this site is used. It is a
              fixed-size slot at every width, so the header never reflows when it
              settles. */}
          <AccountControl />
        </div>
      </div>
    </header>
  )
}
