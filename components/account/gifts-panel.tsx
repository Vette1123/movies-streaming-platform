'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Gift, Plus, Share2, Users } from 'lucide-react'
import { toast } from 'sonner'

import { siteConfig } from '@/config/site'
import { loadAccountData } from '@/lib/account-load'
import {
  trackApiError,
  trackFeatureUsed,
  trackInviteShared,
} from '@/lib/analytics'
import { REFERRALS_PER_MONTH } from '@/lib/billing/gifts'
import { invitePath } from '@/lib/invite'
import { useAccount } from '@/hooks/use-account'
import { useCopy } from '@/hooks/use-copy'
import { useShare } from '@/hooks/use-share'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SkeletonRows } from '@/components/ui/skeleton'

import { LoadFailed } from './load-failed'

interface GiftCode {
  code: string
  months: number
  created_at: number
  used: boolean
}

interface Overview {
  codes: GiftCode[]
  referrals: number
  /** Signed up, not yet counted: they have not played or saved anything. */
  pendingReferrals?: number
  earned: number
  toNext: number
  /** Absent only if the Worker predates invite links. */
  inviteCode?: string
  maxMonths?: number
}

/**
 * Two ways a month of supporter moves between people.
 *
 * Both are here rather than in two sections because they are the same idea from
 * two sides — you can hand somebody a month deliberately, or earn one by
 * bringing people in — and somebody looking for either is looking for this page.
 *
 * Redeeming is open to everyone, including people who have never paid. It has to
 * be: being given a month is how somebody finds out what they would be paying
 * for. So is the invite link, for the same reason: three friends in is how a
 * free account gets a month of everything without paying.
 */
export function GiftsPanel() {
  const { pro, signedIn } = useAccount()
  const [data, setData] = useState<Overview | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  // A failed refresh keeps the codes already on screen.
  const load = useCallback(async (): Promise<boolean> => {
    const next = await loadAccountData<Overview>(
      '/api/gifts',
      'gifts_load',
      ({ codes }) => Array.isArray(codes)
    )
    if (next) setData(next)
    setFailed(next === null)
    return next !== null
  }, [])

  useEffect(() => {
    if (signedIn !== true) return
    // Fetch-on-mount: the codes live on the server and there is nothing to show
    // until they arrive. The rule fires on the synchronous failure branch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load, signedIn])

  const send = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      setBusy(true)
      try {
        const response = await fetch('/api/gifts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const payload = await response.json().catch(() => null)
        const action = String(body.action ?? 'unknown')
        if (!response.ok || payload?.success !== true) {
          toast(payload?.error ?? 'That did not work. Try again.')
          trackFeatureUsed({
            feature: 'gifts',
            action,
            outcome: 'failed',
            status: response.status,
          })
          return false
        }
        trackFeatureUsed({ feature: 'gifts', action, outcome: 'ok' })
        if (!(await load())) {
          toast('Done, but this page could not refresh. Reload to see it.')
        }
        return true
      } catch {
        toast('Could not reach the server.')
        trackApiError({
          source: 'gifts_action',
          message: 'network failure',
          expected: true,
        })
        return false
      } finally {
        setBusy(false)
      }
    },
    [load]
  )

  if (!data && !failed) return <SkeletonRows rows={3} />

  const redeem = (
    <Redeem busy={busy} onRedeem={(code) => send({ action: 'redeem', code })} />
  )

  if (!data) {
    return (
      <div className="space-y-10">
        {redeem}
        <LoadFailed onRetry={load}>
          Your codes and invites could not be loaded. Nothing is lost: they are
          stored on your account.
        </LoadFailed>
      </div>
    )
  }

  return (
    <div className="space-y-10">
      {redeem}

      <Referrals
        referrals={data.referrals}
        pendingReferrals={data.pendingReferrals ?? 0}
        earned={data.earned}
        toNext={data.toNext}
        inviteCode={data.inviteCode}
        maxMonths={data.maxMonths}
        pro={pro === true}
      />

      {pro && (
        <GiveAway
          codes={data.codes}
          busy={busy}
          onMint={() => send({ action: 'mint' })}
        />
      )}
    </div>
  )
}

function Redeem({
  busy,
  onRedeem,
}: {
  busy: boolean
  onRedeem: (code: string) => Promise<boolean>
}) {
  const [code, setCode] = useState('')

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault()
        const ok = await onRedeem(code)
        if (ok) {
          setCode('')
          toast('A month of supporter is on your account.')
        }
      }}
    >
      <Label htmlFor="gift-code">Got a code?</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="gift-code"
          value={code}
          maxLength={16}
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCD-EFGH-JK"
          onChange={(event) => setCode(event.target.value)}
          className="w-56 max-w-full font-mono tracking-wider uppercase"
        />
        <Button type="submit" disabled={busy || code.trim().length < 10}>
          <Gift className="mr-2 size-4" />
          Redeem
        </Button>
      </div>
      <p className="max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
        A month of everything supporters get, added on top of anything you
        already have. No card, nothing to cancel — when the month is up it
        simply stops.
      </p>
    </form>
  )
}

function GiveAway({
  codes,
  busy,
  onMint,
}: {
  codes: GiftCode[]
  busy: boolean
  onMint: () => Promise<boolean>
}) {
  const live = codes.filter((entry) => !entry.used)

  return (
    <section className="space-y-3 border-t pt-6">
      <div>
        <p className="text-sm font-medium">Give a month away</p>
        <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
          Mint a code and send it to whoever you keep telling about this. It
          costs you nothing and it does not touch your own support — it is the
          honest version of a referral link.
        </p>
      </div>

      {live.length > 0 && (
        <ul className="space-y-2">
          {live.map((entry) => (
            <li key={entry.code}>
              <CodeRow code={entry.code} />
            </li>
          ))}
        </ul>
      )}

      <Button
        variant="outline"
        aria-disabled={busy}
        onClick={() => {
          if (!busy) void onMint()
        }}
      >
        <Plus className="mr-2 size-4" />
        New code
      </Button>

      {codes.some((entry) => entry.used) && (
        <p className="text-xs text-muted-foreground">
          {codes.filter((entry) => entry.used).length} of your codes have been
          used.
        </p>
      )}
    </section>
  )
}

function CodeRow({ code }: { code: string }) {
  const { copied, copy } = useCopy()

  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded-md bg-muted px-3 py-2 font-mono text-sm tracking-widest">
        {code}
      </code>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Copy ${code}`}
        onClick={() => void copy(code)}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </Button>
      <span role="status" className="sr-only">
        {copied ? `${code} copied` : ''}
      </span>
    </div>
  )
}

function Referrals({
  referrals,
  pendingReferrals,
  earned,
  toNext,
  inviteCode,
  maxMonths,
  pro,
}: {
  referrals: number
  pendingReferrals: number
  earned: number
  toNext: number
  inviteCode?: string
  maxMonths?: number
  pro: boolean
}) {
  const capped = maxMonths !== undefined && earned >= maxMonths

  return (
    <section className="space-y-3 border-t pt-6">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          <Users className="size-4" />
          Invite {REFERRALS_PER_MONTH} friends, get a month free
        </p>
        <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
          Every {REFERRALS_PER_MONTH} people who make an account from your link
          {pro ? ' or your public page' : ''} and then watch or save something
          is a month of everything supporters get, added automatically
          {maxMonths ? `, up to ${maxMonths} months` : ''}. Nothing to claim and
          no card.
        </p>
      </div>
      {inviteCode && <InviteLink code={inviteCode} />}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <Figure value={referrals} label="counted" />
        <Figure
          value={earned}
          label={earned === 1 ? 'month earned' : 'months earned'}
        />
        <p className="text-sm text-muted-foreground">
          {capped
            ? 'That is every month invites can earn. Thank you.'
            : `${toNext} more for the next one.`}
        </p>
      </div>
      {pendingReferrals > 0 && (
        <p className="max-w-[62ch] text-xs text-muted-foreground">
          {pendingReferrals === 1
            ? '1 sign-up is waiting until they start watching or saving.'
            : `${pendingReferrals} sign-ups are waiting until they start watching or saving.`}
        </p>
      )}
    </section>
  )
}

/** Through `useShare`: a phone gets the native sheet, a desktop the clipboard. */
function InviteLink({ code }: { code: string }) {
  const { share } = useShare()
  const path = invitePath(code)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="max-w-full truncate rounded-md bg-muted px-3 py-2 font-mono text-sm">
        {siteConfig.websiteURL}
        {path}
      </code>
      <Button
        variant="outline"
        size="sm"
        onClick={async () => {
          const native = await share({
            title: 'Reely',
            surface: 'gift_invite',
            path,
            text: 'Films and shows, free. Make an account with my link:',
            copied: 'Invite link copied.',
          })
          trackInviteShared({ method: native ? 'share' : 'copy' })
        }}
      >
        <Share2 className="mr-2 size-4" />
        Share invite link
      </Button>
    </div>
  )
}

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <p className="flex items-baseline gap-2">
      <span className="font-mono text-2xl font-semibold tabular-nums">
        {value}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </p>
  )
}
