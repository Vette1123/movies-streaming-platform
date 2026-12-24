'use client'

import { CloudOff, Home, RotateCw, SearchX } from 'lucide-react'

import { trackRetryClicked } from '@/lib/analytics'
import { isNotFound } from '@/lib/api-client'
import { retryWithCheck } from '@/lib/challenge-hop'
import { EmptyState } from '@/components/ui/empty-state'

const GO_HOME = { href: '/', label: 'Go to Reely', icon: Home }

/**
 * What a fallback page says when it has nothing to draw.
 *
 * Only a 404 means the thing is gone. A dropped connection used to tell people
 * that a list "was unpublished, or the link is wrong", about a list that is
 * there, on a page with no way to ask again.
 */
export function PageUnavailable({
  error,
  what,
  missing,
  retrying,
  onRetry,
}: {
  error: unknown
  /** 'list', 'title': the word in "Couldn't load this …". */
  what: string
  missing: { title: string; description: string }
  retrying: boolean
  onRetry: () => void
}) {
  if (isNotFound(error)) {
    return (
      <EmptyState
        icon={SearchX}
        headingLevel="h1"
        title={missing.title}
        description={missing.description}
        primaryAction={GO_HOME}
        className="min-h-[60vh]"
      />
    )
  }

  return (
    <EmptyState
      icon={CloudOff}
      headingLevel="h1"
      title={`Couldn't load this ${what}`}
      description="The request didn't come back. This is usually a passing network hiccup — try again in a moment."
      primaryAction={{
        label: retrying ? 'Trying…' : 'Try again',
        icon: RotateCw,
        onClick: () => {
          if (retrying) return
          trackRetryClicked({ surface: 'fallback_page', what })
          retryWithCheck()
          onRetry()
        },
      }}
      secondaryAction={GO_HOME}
      className="min-h-[60vh]"
    />
  )
}
