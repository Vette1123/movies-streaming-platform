/** Routes the floating install bar stays off. A bar over a full-bleed reel sits
 * on the video, and in focus mode it is the only thing on screen that is not the
 * film. On /support it covered the prices at phone width (2026-12-22). On /tv it
 * covered the steps, and offered a second, different "Install Reely" beside the
 * TV app's own download. */
const QUIET_ROUTES = ['/reels', '/support', '/tv']

// Whole segments only: a bare prefix would take /tv-shows down with /tv.
export const isInstallQuiet = (pathname: string | null) =>
  QUIET_ROUTES.some(
    (route) => pathname === route || !!pathname?.startsWith(`${route}/`)
  )
