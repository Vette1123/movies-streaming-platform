'use client'

import * as React from 'react'
import { ArrowUpRight, Mail } from 'lucide-react'

import {
  paidMailto,
  PRO_EMAIL,
  proMailto,
  sponsorCheckoutUrl,
  SUPPORT_PRICES,
  yearlyAnchor,
  type PaidPlan,
} from '@/config/support'
import { signInHref } from '@/lib/account'
import { trackCheckoutStarted, trackFeatureUsed } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import { useAccountIdentity } from '@/hooks/use-account'
import { buttonVariants } from '@/components/ui/button'

// Derived rather than typed: a hand-written "save $10" is how a price change
// turns into a lie.
const YEARLY_SAVING = SUPPORT_PRICES.monthly * 12 - SUPPORT_PRICES.yearly

const PLANS: {
  name: PaidPlan
  key: 'monthly' | 'yearly' | 'lifetime'
  price: number
  per: string
  note: string
  badge?: string
  featured?: boolean
}[] = [
  {
    name: 'Monthly',
    key: 'monthly',
    price: SUPPORT_PRICES.monthly,
    per: 'a month',
    note: 'Cancel whenever you like',
  },
  {
    name: 'Yearly',
    key: 'yearly',
    price: SUPPORT_PRICES.yearly,
    per: 'for 12 months',
    note: `Works out at ${yearlyAnchor()}. Nothing renews`,
    badge: `Save $${YEARLY_SAVING}`,
    featured: true,
  },
  {
    name: 'Lifetime',
    key: 'lifetime',
    price: SUPPORT_PRICES.lifetime,
    per: 'once',
    note: 'Yours for good, in every app I build',
    badge: 'Best value',
  },
]

// Signing in leaves the page, and somebody who does it after paying should come
// back to a mail that still names the plan they bought.
const OPENED_KEY = 'reely-plan-opened'

function readOpened(): PaidPlan | null {
  try {
    const saved = window.sessionStorage.getItem(OPENED_KEY)
    return PLANS.find(({ name }) => name === saved)?.name ?? null
  } catch {
    return null
  }
}

function saveOpened(plan: PaidPlan) {
  try {
    window.sessionStorage.setItem(OPENED_KEY, plan)
  } catch {
    // Storage blocked: the plan still holds until the page is left.
  }
}

/**
 * The three plans, each row a link straight to that tier's checkout.
 *
 * The rows used to be plain text beside a "Get Pro by email" button, and the
 * page lost nearly everybody there: 31 people arrived from a support link in 45
 * days and 2 started a purchase. Paying now takes one press. GitHub never tells
 * us which Reely account a payment is for, so the second step (the address to
 * switch on) stays visible the whole time and takes over once a plan is opened.
 */
export function PlanLadder() {
  const { ready, signedIn, email } = useAccountIdentity()
  const [opened, setOpened] = React.useState<PaidPlan | null>(null)
  const account = signedIn ? email : null

  React.useEffect(() => {
    // Browser-only state with no server answer. Same shape as use-account.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpened(readOpened())
  }, [])

  return (
    <div
      id="plans"
      className="scroll-mt-24 divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/70 bg-card/30"
    >
      <p className="p-5 text-sm leading-relaxed text-muted-foreground sm:px-6">
        You pay on GitHub Sponsors with a free GitHub account. Reely never sees
        a card number. No GitHub?{' '}
        <a
          href={proMailto('Any plan', account)}
          className="text-foreground underline underline-offset-4"
        >
          Email me instead
        </a>
        .
      </p>
      {PLANS.map(({ name, key, price, per, note, badge, featured }) => (
        <a
          key={name}
          href={sponsorCheckoutUrl(name)}
          target="_blank"
          rel="noopener"
          aria-label={`Get ${name}, $${price} ${per}. ${note}.${badge ? ` ${badge}.` : ''} Opens GitHub Sponsors in a new tab`}
          onClick={() => {
            setOpened(name)
            saveOpened(name)
            trackCheckoutStarted({
              plan: key,
              signedIn: signedIn === true,
              surface: 'support_plans',
            })
          }}
          className={cn(
            'group flex items-center justify-between gap-4 p-5 transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset active:bg-primary/15 sm:gap-6 sm:p-6',
            featured && 'bg-linear-to-r from-primary/10 to-transparent'
          )}
        >
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 font-semibold">
              {name}
              {badge && (
                <span className="shrink-0 rounded-full bg-background/70 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-primary ring-1 ring-primary/30">
                  {badge}
                </span>
              )}
            </span>
            <span className="mt-1 block max-w-[34ch] text-sm leading-relaxed text-muted-foreground">
              {note}
            </span>
            <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 group-hover:underline">
              Get {name}
              <ArrowUpRight className="size-4 shrink-0" aria-hidden />
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-mono text-4xl leading-none font-semibold tabular-nums">
              <span className="align-super text-lg text-muted-foreground">
                $
              </span>
              {price}
            </span>
            <span className="mt-1.5 block text-xs text-muted-foreground">
              {per}
            </span>
          </span>
        </a>
      ))}

      <div className={cn('space-y-3 p-5 sm:p-6', opened && 'bg-primary/10')}>
        <p
          aria-live="polite"
          className="text-sm leading-relaxed text-muted-foreground"
        >
          <PayStep opened={opened} account={ready ? account : null} />
        </p>
        <a
          href={paidMailto(opened, account)}
          onClick={() =>
            trackFeatureUsed({ feature: 'pro_payment', action: 'paid_mail' })
          }
          className={buttonVariants({
            variant: opened ? 'default' : 'outline',
            size: 'lg',
          })}
        >
          <Mail className="mr-2 size-4 shrink-0" />
          I have paid
        </a>
        {/* A desktop with no mail app does nothing on a mailto: link, and this
            is pressed after the money has left. */}
        <p className="text-sm leading-relaxed text-muted-foreground">
          No email app here? Write to{' '}
          <span className="font-medium whitespace-nowrap text-foreground select-all">
            {PRO_EMAIL}
          </span>{' '}
          with your plan and the address you sign in with.
          {ready && !signedIn && (
            <>
              {' '}
              <a
                href={signInHref('/support')}
                className="text-foreground underline underline-offset-4"
              >
                Sign in
              </a>{' '}
              and the email fills that address in for you.
            </>
          )}
        </p>
      </div>
    </div>
  )
}

function PayStep({
  opened,
  account,
}: {
  opened: PaidPlan | null
  account: string | null
}) {
  // Exactly what the button does: it opens a draft, and Pro follows the payment.
  const send = account ? (
    <>
      It opens an email with{' '}
      <span className="inline-block max-w-full align-bottom font-medium wrap-anywhere text-foreground">
        {account}
      </span>{' '}
      filled in. Send it
    </>
  ) : (
    'It opens an email. Add the address you sign in to Reely with and send it'
  )
  return (
    <>
      {opened ? (
        <>
          <span className="font-semibold text-foreground">
            {opened} opened in a new tab.
          </span>{' '}
          Once you have paid, press “I have paid”.
        </>
      ) : (
        'After you pay, press “I have paid”.'
      )}{' '}
      {send}, and Pro goes on for that address once the payment shows.
    </>
  )
}
