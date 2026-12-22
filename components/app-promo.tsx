'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useInView } from 'react-intersection-observer'

import { trackFeatureUsed } from '@/lib/analytics'
import { COMPANION_APPS } from '@/lib/apps'
import { pagePlacement } from '@/lib/offers'
import { promosBeside, type Promo } from '@/lib/promo'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { useSlotOffer } from '@/components/sponsor-card'
import { StoreLink } from '@/components/store-link'

// Cross-promo for our own apps in PROMOS order: side by side on a wide screen,
// stacked below that. Everything is first party and the box is sized by its
// markup, so it costs no third-party script and no layout shift.
export function AppPromo({ placement }: { placement: string }) {
  // The sponsor card sits right above this strip on most pages; promosBeside
  // leaves out the app it is already showing.
  const promos = promosBeside(useSlotOffer(pagePlacement(usePathname())))
  return (
    <div
      className={cn(
        'grid gap-x-10 gap-y-6',
        promos.length > 1 && 'lg:grid-cols-2'
      )}
    >
      {promos.map((promo) => (
        <PromoItem key={promo.slug} promo={promo} placement={placement} />
      ))}
    </div>
  )
}

/** Counted once a visit: the footer is a new node on every page (PerPage). */
const countedThisVisit = new Set<string>()

function PromoItem({ promo, placement }: { promo: Promo; placement: string }) {
  const app = COMPANION_APPS.find(({ slug }) => slug === promo.slug)
  const [ref, inView] = useInView({ triggerOnce: true, threshold: 0.5 })

  useEffect(() => {
    const view = `${placement}:${promo.slug}`
    if (!inView || countedThisVisit.has(view)) return
    countedThisVisit.add(view)
    trackFeatureUsed({
      feature: 'promo_shown',
      action: promo.slug,
      placement,
    })
  }, [inView, placement, promo.slug])

  if (!app) return null

  return (
    <div ref={ref}>
      <StoreLink
        app={app}
        onOpen={() =>
          trackFeatureUsed({
            feature: 'promo_click',
            action: promo.slug,
            placement,
          })
        }
        className="group flex flex-wrap items-start gap-x-4 gap-y-3 font-normal text-muted-foreground hover:text-muted-foreground sm:items-center"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- static export, already the shown size */}
        <img
          src={promo.image}
          alt={promo.name}
          width={48}
          height={48}
          loading="lazy"
          decoding="async"
          className="size-12 shrink-0 rounded-xl"
        />
        <span className="min-w-0 flex-1 basis-40">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-base font-semibold text-foreground">
              {promo.headline}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap">
              Our app
            </span>
          </span>
          <span className="mt-1 block max-w-[62ch] leading-relaxed">
            {promo.body}
          </span>
        </span>
        <span
          className={cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            'w-full shrink-0 transition-transform duration-150 ease-out group-active:scale-[0.97] sm:w-auto'
          )}
        >
          {promo.cta}
        </span>
      </StoreLink>
    </div>
  )
}
