import { Metadata } from 'next'

import { siteConfig } from '@/config/site'
import { SITE_CARD } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { PageBreadcrumb } from '@/lib/structured-data'

export const metadata: Metadata = withSiteSocial({
  title: "What's your mood?",
  description:
    'Pick a mood — cozy, adrenaline, mind-bending, scare me — and get a hand-tuned stack of movies and shows that fit it right now, with trailers and where to watch.',
  alternates: { canonical: '/mood' },
  openGraph: {
    images: SITE_CARD,
    title: "What's your mood?",
    description: 'Pick a mood, get the stack that fits it.',
    url: `${siteConfig.websiteURL}/mood`,
    type: 'website',
  },
})

export default function MoodLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <PageBreadcrumb name="Mood" url="/mood" />
      {children}
    </>
  )
}
