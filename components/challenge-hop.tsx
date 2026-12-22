'use client'

import { trackFeatureUsed } from '@/lib/analytics'
import { installChallengeHop, passResult } from '@/lib/challenge-hop'

// Installed when this module evaluates, not in an effect: a child's effect runs
// before its parent's, so a page's first API call would otherwise beat it.
if (typeof window !== 'undefined')
  installChallengeHop((o) =>
    trackFeatureUsed({
      feature: 'security_check',
      action: o.how,
      outcome: passResult(o),
      ms: o.ms,
    })
  )

export function ChallengeHop() {
  return null
}
