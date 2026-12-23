'use client'

import { Download } from 'lucide-react'

import { trackFeatureUsed } from '@/lib/analytics'
import { buttonVariants } from '@/components/ui/button'

/**
 * Direct download for the TV app and the Kodi add-on. One component so both
 * guides report the same `feature_used` shape under `tv_link`.
 */
export function TvDownload({
  href,
  label,
  action,
}: {
  href: string
  label: string
  action: 'download' | 'download_apk'
}) {
  return (
    <a
      href={href}
      download
      onClick={() => trackFeatureUsed({ feature: 'tv_link', action })}
      className={buttonVariants({ size: 'lg' })}
    >
      <Download className="mr-2 size-4" />
      {label}
    </a>
  )
}
