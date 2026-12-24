'use client'

import React from 'react'
import { useQuery } from '@tanstack/react-query'

import { getJson } from '@/lib/api-client'
import type { PublicList } from '@/lib/lists/routes'
import { listDescription } from '@/lib/seo-description'
import { useLocationPathname } from '@/hooks/use-location-pathname'
import { useServedMetadata } from '@/hooks/use-served-metadata'
import { useShownError } from '@/hooks/use-shown-error'
import { PublicListView } from '@/components/lists/public-list-view'
import { PageUnavailable } from '@/components/media/page-unavailable'

// The shell for /l/<slug>. There is no prerendered page for a published list —
// lists are created after the build, by people — so the Worker always answers
// this route, injecting the real title, description, OG tags and JSON-LD into
// this page's exported HTML (see handleListPage in cloudflare/worker.js) before
// the client fetches the items to draw.

const parseSlug = (pathname: string): string | null =>
  pathname.match(/^\/l\/([A-Za-z0-9-]{1,64})/)?.[1] ?? null

export default function ListFallbackPage() {
  const pathname = useLocationPathname()
  const slug = React.useMemo(() => parseSlug(pathname), [pathname])

  const query = useQuery<PublicList>({
    queryKey: ['public-list', slug],
    enabled: Boolean(slug),
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const body = await getJson<{ success?: boolean; list?: PublicList }>(
        `/api/list/${slug}`
      )
      if (!body?.success || !body.list) throw new Error('list missing')
      return body.list
    },
  })
  const { data, isFetching, refetch } = query
  const failure = useShownError(query)

  // Hydration wipes the head the Worker wrote — see use-served-metadata.
  useServedMetadata(
    data?.name
      ? {
          title: data.name,
          description: listDescription(
            data.description,
            data.items?.length ?? 0,
            data.owner
          ),
        }
      : null
  )

  if (failure) {
    return (
      <PageUnavailable
        error={failure}
        what="list"
        missing={{
          title: 'This list is not here',
          description:
            'It was unpublished, or the link is wrong. Lists can be taken down by the person who made them at any time.',
        }}
        retrying={isFetching}
        onRetry={() => void refetch()}
      />
    )
  }

  if (!data) {
    return (
      <div className="container max-w-6xl animate-pulse py-20 lg:py-28">
        <div className="mb-10 h-10 w-2/3 max-w-md rounded-lg bg-muted/30" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="aspect-2/3 rounded-lg bg-muted/30" />
          ))}
        </div>
      </div>
    )
  }

  return <PublicListView list={data} />
}
