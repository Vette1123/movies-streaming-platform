import { Metadata } from 'next'

import { siteConfig } from '@/config/site'
import { SITE_CARD } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { PageBreadcrumb } from '@/lib/structured-data'

export const metadata: Metadata = withSiteSocial({
  title: 'Watch Together (beta)',
  description:
    'Start a title, share a code, and everyone stays on the same second — play, pause and seeks follow the host automatically, so movie night works from anywhere.',
  alternates: { canonical: '/watch-together' },
  openGraph: {
    images: SITE_CARD,
    title: 'Watch Together (beta)',
    description: 'One code, same second, wherever everyone is.',
    url: `${siteConfig.websiteURL}/watch-together`,
    type: 'website',
  },
})

export default function WatchTogetherLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <PageBreadcrumb name="Watch Together" url="/watch-together" />
      {children}
    </>
  )
}
