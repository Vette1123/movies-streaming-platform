import { toast } from 'sonner'

import { withEpisode, type UnairedTarget } from '@/lib/airing'

/**
 * The answer to a press on an episode that is not out. One id, so tapping along
 * a row of them replaces the line instead of stacking.
 */
export const sayWhenItAirs = (episode: number, unaired: UnairedTarget) =>
  toast(`Episode ${episode} is not out yet`, {
    id: 'episode-unaired',
    description: withEpisode(unaired.label, unaired.behind ?? null),
  })
