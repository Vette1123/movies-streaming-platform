import type { CollectionDetails } from '@/types/collection'
import { franchiseFacts } from '@/lib/collection-intro'
import { HubTile } from '@/components/media/hub-tile'
import { MediaPosterFallback } from '@/components/media/media-poster-fallback'

/** One franchise on /collections: its poster, its name, how many films, when. */
export const FranchiseTile = ({
  franchise: { id, name, poster_path, parts },
}: {
  franchise: Pick<CollectionDetails, 'id' | 'name' | 'poster_path' | 'parts'>
}) => {
  const { count, years } = franchiseFacts(parts ?? [])
  return (
    <HubTile
      href={`/collection/${id}`}
      name={name}
      image={poster_path}
      fallback={<MediaPosterFallback itemType="movie" title={name} iconOnly />}
    >
      {/* `dir="auto"` aligns the facts with an Arabic name; `<bdi>` keeps their
          own words in order there ("2 movies", not "movies 2"). */}
      <div dir="auto" className="space-y-1">
        <p
          title={name}
          className="line-clamp-3 text-sm font-medium text-pretty wrap-break-word"
        >
          {name}
        </p>
        {parts?.length > 0 && (
          <p className="text-xs text-muted-foreground tabular-nums">
            <bdi>
              {count}
              {years && (
                <>
                  , <span className="whitespace-nowrap">{years}</span>
                </>
              )}
            </bdi>
          </p>
        )}
      </div>
    </HubTile>
  )
}
