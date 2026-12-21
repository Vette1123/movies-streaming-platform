/**
 * How somebody gets Pro, and what it costs.
 *
 * Every plan is a GitHub Sponsors tier, and a plan's button opens that tier's
 * checkout directly (`sponsorCheckoutUrl`). GitHub does not say which Reely
 * account a payment is for, so the buyer then sends `paidMailto` with the
 * address they sign in with, and the owner grants Pro with `pnpm pro <address>`
 * (scripts/grant-pro.mjs). That writes the `supporters` row, and an address with
 * no account yet is claimed on its first sign-in (lib/billing/supporters.ts).
 * `proMailto` is the route for somebody with no GitHub account.
 */
export const SUPPORT_TAG = 'Reely'

/** Where every payment lands, Pro and a sponsor's fixed month alike. */
export const GITHUB_SPONSORS_URL = 'https://github.com/sponsors/Vette1123'

/** Where a request for Pro goes. One constant; every buy button reads it. */
export const PRO_EMAIL = 'booogado@gmail.com'

/** The plans, as the subject line names them. */
export type ProPlan = 'Monthly' | 'Yearly' | 'Lifetime' | 'Any plan'

/** A plan with a price, as opposed to "Any plan". */
export type PaidPlan = Exclude<ProPlan, 'Any plan'>

/**
 * GitHub's own id for each tier. Changing a price on GitHub makes a NEW tier
 * with a new id, so a price change is this table and SUPPORT_PRICES together.
 */
export const SPONSOR_TIER_IDS: Record<PaidPlan, number> = {
  Monthly: 642517,
  Yearly: 680005,
  Lifetime: 680006,
}

/** Straight to that tier's checkout, past the profile page. */
export const sponsorCheckoutUrl = (plan: PaidPlan): string =>
  `${GITHUB_SPONSORS_URL}/sponsorships?tier_id=${SPONSOR_TIER_IDS[plan]}`

/**
 * "I have paid": what the owner needs to switch Pro on. The subject must never
 * contain "Reely Pro": a Gmail filter answers that phrase with payment
 * instructions, which is the wrong reply to somebody who has just paid.
 */
export function paidMailto(
  plan: PaidPlan | null,
  accountEmail: string | null
): string {
  const subject = `${SUPPORT_TAG} payment sent${plan ? `: ${plan}` : ''}`
  const body = [
    'Hi, I have paid on GitHub Sponsors.',
    '',
    `Plan: ${plan ?? ''}`,
    `The email I sign in to Reely with: ${accountEmail ?? ''}`,
    'My GitHub username: ',
    '',
  ].join('\n')
  return `mailto:${PRO_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/**
 * A pre-filled mail asking for Pro: the plan in the subject, and the address to
 * switch on in the body, because Pro is granted to the sign-in email and a
 * request that does not name it costs a round trip.
 */
export function proMailto(plan: ProPlan, accountEmail: string | null): string {
  const subject = `${SUPPORT_TAG} Pro — ${plan}`
  const body = [
    `Hi, I would like Reely Pro (${plan}).`,
    '',
    `The email I sign in to Reely with: ${accountEmail ?? ''}`,
    '',
  ].join('\n')
  return `mailto:${PRO_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/**
 * A pre-filled mail about the sponsor slot (/advertise). Same inbox as Pro:
 * both are money, and both are answered by hand. The body lists what the
 * first reply needs, so the thread starts at the offer, not at questions.
 */
export function sponsorMailto(): string {
  const subject = `${SUPPORT_TAG} sponsor slot`
  const body = [
    'Hi, I would like to sponsor Reely.',
    '',
    'Company and website:',
    'Affiliate (referral link + coupon) or a fixed month:',
    'Month(s) wanted:',
    'Coupon code and what it gives:',
    '',
  ].join('\n')
  return `mailto:${PRO_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/**
 * What each plan costs, in whole dollars. A lifetime is a MULTIPLE of the
 * yearly, never a discount on it: priced under the annual it kills the annual
 * and pays for itself inside a year.
 */
export const SUPPORT_PRICES = { monthly: 5, yearly: 50, lifetime: 99 } as const

/**
 * Where a human answers.
 *
 * Printed wherever money is involved, and deliberately an address rather than a
 * form: a payment that did not switch anything on is a problem the person who
 * paid cannot debug, and one they will abandon rather than hunt for a contact
 * page. There is no ticket system behind it — it is one mailbox, read by the
 * person who wrote the code.
 *
 * The owner's own inbox, the same one as `PRO_EMAIL` (owner, 2026-11-28: "direct
 * one"). It used to be support@reely.space, which Email Routing forwarded to a
 * different inbox than the one the Pro mail and its Gmail filters live in. That
 * address still forwards, so a link already out there is not lost, and the
 * Cloudflare account alerts still go to it (scripts/cf-alerts.mjs).
 */
export const SUPPORT_EMAIL = PRO_EMAIL

/** A pre-addressed mail, so nobody has to explain which site they mean. */
export const supportMailto = (subject: string): string =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${SUPPORT_TAG} — ${subject}`)}`

/**
 * The prices as one sentence, and as one compact row.
 *
 * Written five times across the site before this existed — the support page,
 * the supporter gate, the account panel, the footer card and the terms page all
 * spelled the same three numbers out by hand, in two different formats. A price
 * change had to be found in five files or one of them would quietly advertise
 * the old number next to a checkout that charges the new one.
 *
 * Two shapes rather than one because two are genuinely needed: prose where
 * there is room for a sentence, and the compact row where there is not.
 */
export const supportPriceLine = (): string =>
  `$${SUPPORT_PRICES.monthly} a month, $${SUPPORT_PRICES.yearly} a year, or $${SUPPORT_PRICES.lifetime} once.`

export const supportPriceRow = (): string =>
  `$${SUPPORT_PRICES.monthly}/month · $${SUPPORT_PRICES.yearly}/year · $${SUPPORT_PRICES.lifetime} once`

/**
 * The yearly price said the way people actually compare prices.
 *
 * $50 against $5 is not a comparison anybody does in their head at a glance,
 * and the one that matters — it is cheaper per month — is invisible until
 * somebody divides. Two decimal places because $4.16 rounded to $4 would
 * advertise a price that does not exist.
 */
export const monthlyEquivalent = (yearly: number): string =>
  `$${(yearly / 12).toFixed(2)}`

export const yearlyAnchor = (): string =>
  `${monthlyEquivalent(SUPPORT_PRICES.yearly)} a month`
