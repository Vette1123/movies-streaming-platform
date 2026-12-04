/**
 * True when `href` is a page of this app, which next/link can prefetch and
 * route to. False for a file (`/rss.xml`, `/sitemap.xml`) or anything off-site.
 *
 * next/link prefetches its target's `__next._tree.txt` segment. For /rss.xml
 * that is /rss.xml/__next._tree.txt, which does not exist, so every footer
 * render sent the Worker a request it could only answer with a 404
 * (2026-12-04, in the Workers Logs behind the observability alert).
 */
export const isAppRoute = (href: string): boolean => {
  if (!href.startsWith('/') || href.startsWith('//')) return false
  const lastSegment = href.split(/[?#]/)[0].split('/').pop() ?? ''
  return !lastSegment.includes('.')
}
