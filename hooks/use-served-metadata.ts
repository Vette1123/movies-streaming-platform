'use client'

import { useEffect } from 'react'

import { siteConfig } from '@/config/site'
import { docTitle } from '@/lib/seo-title'

/**
 * Put back the head the Worker wrote, after React has hydrated over it.
 *
 * The fallback shells are served under a URL they do not own: the Worker takes
 * `/media-fallback.html` and streams it as `/movies/<id>` with the real title,
 * description, canonical, OG tags and `index, follow` injected into the head.
 * Then the page hydrates — and React re-renders the head from the SHELL's own
 * metadata, which is the root layout's defaults plus the shell layout's
 * `noindex, nofollow`. Everything the Worker wrote is gone by the time the page
 * is interactive.
 *
 * Googlebot renders JavaScript. What it files is the head AFTER that render, so
 * every tail page looked like: `noindex, nofollow`, canonical pointing at the
 * homepage, and the site's generic description. Search Console said so —
 * 9,274 "Excluded by 'noindex' tag", 6,961 "Duplicate without user-selected
 * canonical" and 10,203 "Crawled - currently not indexed", against ~13,900 tail
 * URLs and climbing from the week the shells shipped.
 *
 * Each shell used to patch `document.title` alone, for the same reason and with
 * the same one-line comment, four times over. This is that fix for the whole
 * head, in one place.
 *
 * Direct DOM writes, in an effect: measured on production, React does not
 * re-assert its own head tags after the first render, so what is written here
 * stays written.
 */
export interface ServedMetadata {
  /** The name of the thing: the <h1>, og:title and twitter:title. */
  title: string
  /**
   * What goes in the tab and the SERP, when that differs from the heading — a
   * detail page adds the search modifiers to it (lib/seo-title.ts). Defaults to
   * `title`, which is right for every shell that is not a detail page.
   */
  docHeading?: string
  description?: string
  /** Absolute URL. */
  image?: string
  /** og:type — 'video.movie', 'profile', 'website'… */
  ogType?: string
  /**
   * False for a page that genuinely must not be indexed. The default is true:
   * these pages are as real as the prerendered ones, which is the whole reason
   * the Worker writes `index, follow` in the first place.
   */
  indexable?: boolean
}

type Attr = 'content' | 'href'

const upsert = (
  selector: string,
  create: () => HTMLElement,
  attribute: Attr,
  value?: string
) => {
  if (!value) return
  // Every match, not the first: two canonicals that disagree are read as no
  // canonical at all, and the shell's copy can sit after the Worker's.
  const existing = [...document.head.querySelectorAll(selector)]
  const elements = existing.length
    ? existing
    : [document.head.appendChild(create())]
  for (const element of elements) element.setAttribute(attribute, value)
}

const named = (name: string, value?: string) =>
  upsert(
    `meta[name="${name}"]`,
    () => {
      const meta = document.createElement('meta')
      meta.setAttribute('name', name)
      return meta
    },
    'content',
    value
  )

const property = (name: string, value?: string) =>
  upsert(
    `meta[property="${name}"]`,
    () => {
      const meta = document.createElement('meta')
      meta.setAttribute('property', name)
      return meta
    },
    'content',
    value
  )

/** The URL as served, without a query string or a trailing slash. */
const canonicalOf = () =>
  `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`

/**
 * Drop the JSON-LD React emitted a second time.
 *
 * The shells are prerendered with the root layout's WebSite and Organization
 * blocks already in the HTML. Hydration re-renders that layout and React
 * APPENDS its head scripts rather than matching the ones already there, so a
 * tail page ends up publishing WebSite and Organization twice — measured on
 * production: five ld+json blocks where the prerendered twin has four.
 *
 * Deduped on the serialized text, not on `@type`: what React repeats is a
 * byte-identical copy of a block the shell already carried, while the Worker's
 * own block (the Movie/TVSeries entity plus its breadcrumb) is unique and has
 * to survive. Comparing text keeps that distinction without parsing anything.
 */
const dedupeJsonLd = () => {
  const seen = new Set<string>()
  document
    .querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')
    .forEach((script) => {
      const body = (script.textContent || '').trim()
      if (!body) return
      if (seen.has(body)) script.remove()
      else seen.add(body)
    })
}

/** What the head reads now, for the parts a late metadata write replaces. */
export interface HeadSnapshot {
  documentTitle: string
  ogTitles: string[]
  canonicals: string[]
}

/**
 * True when something wrote over the served head after we did.
 *
 * Next's metadata outlet commits after hydration, on its own schedule. When the
 * data comes back first (a payload inlined for a rendering crawler, or a warm
 * query cache) our writes land first and Next's land on top: the generic title,
 * a second og:title and description (2026-12-03, measured in workerd).
 */
export function headIsStale(
  head: HeadSnapshot,
  want: { canonical: string; documentTitle?: string; ogTitle?: string }
): boolean {
  if (head.canonicals.some((href) => href !== want.canonical)) return true
  if (want.documentTitle && head.documentTitle !== want.documentTitle)
    return true
  return Boolean(
    want.ogTitle && head.ogTitles.some((content) => content !== want.ogTitle)
  )
}

const snapshot = (): HeadSnapshot => ({
  documentTitle: document.title,
  ogTitles: [
    ...document.head.querySelectorAll('meta[property="og:title"]'),
  ].map((meta) => meta.getAttribute('content') ?? ''),
  canonicals: [...document.head.querySelectorAll('link[rel="canonical"]')].map(
    (link) => link.getAttribute('href') ?? ''
  ),
})

export function useServedMetadata(meta: ServedMetadata | null): void {
  const { title, docHeading, description, image, ogType, indexable } =
    meta ?? {}

  useEffect(() => {
    const canonical = canonicalOf()
    const want = {
      canonical,
      documentTitle: title ? docTitle(docHeading || title) : undefined,
      ogTitle: title,
    }
    apply()
    // Re-apply whenever a later write leaves the head stale. Our own writes
    // leave it current, so this settles after one pass instead of looping.
    const observer = new MutationObserver(() => {
      if (headIsStale(snapshot(), want)) apply()
    })
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    })
    return () => observer.disconnect()

    function apply() {
      // The canonical needs nothing but the URL, so it goes back on the first
      // effect rather than waiting for the data. Until it does, the head says
      // what the shell's metadata says — canonical: the homepage — and a renderer
      // that snapshots before the fetch lands, or never gets it, files the page
      // as a duplicate of `/`.
      upsert(
        'link[rel="canonical"]',
        () => {
          const link = document.createElement('link')
          link.setAttribute('rel', 'canonical')
          return link
        },
        'href',
        canonical
      )
      property('og:url', canonical)

      if (!title) return
      const heading = title

      // The tab and the SERP title carry the site name; og:title and
      // twitter:title below do not — that is what the prerendered pages do.
      document.title = docTitle(docHeading || heading)
      named(
        'robots',
        indexable === false ? 'noindex, nofollow' : 'index, follow'
      )
      named('description', description)

      property('og:title', heading)
      property('og:description', description)
      property('og:type', ogType || 'website')
      property('og:site_name', siteConfig.name)
      property('og:image', image)
      named('twitter:title', heading)
      named('twitter:description', description)
      named('twitter:image', image)
      dedupeJsonLd()
    }
  }, [description, docHeading, image, indexable, ogType, title])
}
