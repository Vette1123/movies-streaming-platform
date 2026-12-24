'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'

import { loadAccountData } from '@/lib/account-load'
import { trackApiError, trackFeatureUsed } from '@/lib/analytics'
import { normaliseHandle } from '@/lib/profile/routes'
import { useAccount } from '@/hooks/use-account'
import { useCopy } from '@/hooks/use-copy'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

import { SettingGroup, SettingSwitch } from './controls'
import { LoadFailed } from './load-failed'
import { SupporterGate } from './supporter-gate'

interface Settings {
  handle: string | null
  published: boolean
  bio: string | null
}

const MAX_BIO = 160

/**
 * The public half of an account: a name, a line, and a switch.
 *
 * The switch is the whole feature. Everything on the page it controls already
 * exists — the library, the ratings, the published lists — so this panel writes
 * three fields and nothing else, and the page at /u/<handle> is assembled from
 * rows that were there anyway.
 */
export function ProfilePanel() {
  const { pro } = useAccount()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [failed, setFailed] = useState(false)
  const [handle, setHandle] = useState('')
  const [bio, setBio] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { copied, copy } = useCopy()

  const apply = useCallback((next: Settings) => {
    setSettings(next)
    setBio(next.bio ?? '')
  }, [])

  const load = useCallback(async () => {
    const next = await loadAccountData<Settings>(
      '/api/profile',
      'profile_load',
      ({ published }) => typeof published === 'boolean'
    )
    if (next) apply(next)
    setFailed(next === null)
  }, [apply])

  useEffect(() => {
    if (!pro) return
    // Fetch-on-mount: the settings live on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load, pro])

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true)
      setError(null)
      try {
        const response = await fetch('/api/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const data = await response.json().catch(() => null)
        // Which field, never its value: a handle or a bio is somebody's words.
        const field = Object.keys(body)[0] ?? 'unknown'
        if (!response.ok || data?.success !== true) {
          setError(data?.error ?? 'That did not save. Try again.')
          trackFeatureUsed({
            feature: 'public_profile',
            action: `saved_${field}`,
            outcome: 'failed',
            status: response.status,
          })
          return
        }
        apply(data as Settings)
        trackFeatureUsed({
          feature: 'public_profile',
          action: `saved_${field}`,
          outcome: 'ok',
          published:
            typeof body.published === 'boolean' ? body.published : undefined,
        })
      } catch {
        setError('Could not reach the server.')
        trackApiError({
          source: 'profile_save',
          message: 'network failure',
          expected: true,
        })
      } finally {
        setBusy(false)
      }
    },
    [apply]
  )

  if (!pro) {
    return (
      <SupporterGate title="A page of your own" surface="account_profile">
        One address — reely.space/your-name — with everything you have finished,
        the titles you rated highest and every list you published. It is the one
        page here you can send to somebody who has never heard of Reely.
      </SupporterGate>
    )
  }

  if (!settings && failed) {
    return (
      <LoadFailed onRetry={load}>
        Your profile settings could not be loaded. Your page is unchanged.
      </LoadFailed>
    )
  }

  if (!settings) {
    return (
      <div aria-hidden className="max-w-xl space-y-4">
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    )
  }

  const url = settings.handle
    ? `${window.location.origin}/u/${settings.handle}`
    : null
  const wanted = normaliseHandle(handle)

  return (
    <div className="max-w-xl space-y-8">
      {settings.handle ? (
        <section className="space-y-3">
          <Label>Your address</Label>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 text-sm">
              {url}
            </code>
            {url ? (
              <>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Copy your profile link"
                  onClick={() => void copy(url)}
                >
                  {copied ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                </Button>
                <span role="status" className="sr-only">
                  {copied ? 'Profile link copied' : ''}
                </span>
                <Button variant="outline" size="icon" asChild>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open your profile"
                  >
                    <ExternalLink className="size-4" />
                  </a>
                </Button>
              </>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Names are kept for good. This one is a link people may already have
            saved, so it is not something to swap around.
          </p>
        </section>
      ) : (
        <section className="space-y-3">
          <Label htmlFor="profile-handle">Pick your name</Label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">
              reely.space/u/
            </span>
            <Input
              id="profile-handle"
              value={handle}
              maxLength={20}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="your-name"
              onChange={(event) => setHandle(event.target.value)}
              className="w-48"
            />
            <Button
              disabled={busy || !wanted}
              onClick={() => void send({ handle: wanted })}
            >
              Claim
            </Button>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Three to twenty characters: letters, numbers and single dashes. You
            get one, and it is yours for good — so pick the one you would put on
            a business card.
          </p>
        </section>
      )}

      <section className="space-y-3">
        <Label htmlFor="profile-bio">A line about you</Label>
        <Input
          id="profile-bio"
          value={bio}
          maxLength={MAX_BIO}
          placeholder="Horror, mostly. Ask me about 1970s Italian cinema."
          onChange={(event) => setBio(event.target.value)}
          onBlur={() => {
            if (bio.trim() === (settings.bio ?? '')) return
            void send({ bio })
          }}
        />
        <p className="text-xs text-muted-foreground">
          {MAX_BIO - bio.length} characters left. Saved when you click away.
        </p>
      </section>

      <SettingGroup>
        <SettingSwitch
          label="Publish the page"
          description="Off, and the address answers as if nobody is there. On, and anyone with the link sees your counts, your highest-rated titles and your published lists. Never your watchlist, your history or your email."
          checked={settings.published}
          disabled={busy || !settings.handle}
          onChange={(next) => void send({ published: next })}
        />
      </SettingGroup>

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
