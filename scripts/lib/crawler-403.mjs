// Which 403s to a "search crawler" are a fire, and which are the site doing
// its job.
//
// The check exists because a 403 to Googlebot is a five-alarm fire: Search
// Console files it as "Blocked due to access forbidden", which is a worse
// signal than the truth. But the WAF refuses some paths on purpose — a
// scanner asking for /.env gets a 403 by design — and a scanner wearing
// Googlebot's name gets the same answer. Both are the site working exactly as
// designed, and both used to count as a fire: on 2026-10-20 the check failed
// on fourteen requests a day, every one of them a spoofed-UA /.env probe, and
// a check that is permanently red is a check nobody reads.
//
// The two rules, both of which have to hold for a 403 to count:
//
//   1. the path is not one the WAF refuses by design, and
//   2. the User-Agent is a crawler's own, not a browser wearing a crawler's
//      name.
//
// A 5xx is always a fire: the WAF answers before the origin, so a 5xx means
// the site itself failed.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isThrottledCrawlerRefusal } from './crawler-throttle.mjs'

/**
 * The extensions the WAF refuses, whoever asks. Mirrors the rules in
 * scripts/cf-waf-setup.mjs — the two lists have to agree, or the health check
 * grades a refusal the operator chose as an outage.
 */
const WAF_PROBE_EXTENSIONS = [
  '.php',
  '.asp',
  '.aspx',
  '.cgi',
  '.env',
  '.sql',
  '.bak',
]

/**
 * The image extensions the export does not ship, so the WAF answers them
 * with a 403 instead of a 404. A verified crawler is let through to a
 * correct 404; an unverified one gets the 403.
 */
const WAF_DEAD_IMAGE_EXTENSIONS = ['.jpg', '.jpeg']

/**
 * The /api/ prefixes a verified crawler may still call: the fallback shells'
 * data (config/crawler-api-allow.json, which robots.ts allows too) and the
 * machine-called routes cf-waf-setup.mjs exempts (NOT_MACHINE_PATH). Every
 * other /api/ path is a 403 to a verified crawler, by design (2026-12-04).
 */
const CRAWLER_API_OPEN = [
  ...JSON.parse(
    fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../config/crawler-api-allow.json'
      ),
      'utf8'
    )
  ),
  '/api/calendar/',
  '/api/og/',
  '/api/library/ingest',
]

const NO_API_UAS = JSON.parse(
  fs.readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../config/crawler-no-api.json'
    ),
    'utf8'
  )
).userAgents.map((token) => token.toLowerCase())

/** A crawler refused on every /api/ path (config/crawler-no-api.json). */
export const isNoApiCrawlerRefusal = (userAgent, requestPath) =>
  (requestPath ?? '').toLowerCase().startsWith('/api/') &&
  NO_API_UAS.some((token) => (userAgent ?? '').toLowerCase().includes(token))

const isCrawlerOffLimitsApi = (lower) =>
  lower.startsWith('/api/') &&
  !CRAWLER_API_OPEN.some((prefix) => lower.startsWith(prefix))

/** True for a path the WAF refuses on purpose. */
export const isWafRefusedPath = (requestPath) => {
  if (!requestPath) return false
  const lower = requestPath.toLowerCase()
  return (
    WAF_PROBE_EXTENSIONS.some((extension) => lower.endsWith(extension)) ||
    WAF_DEAD_IMAGE_EXTENSIONS.some((extension) => lower.endsWith(extension)) ||
    isCrawlerOffLimitsApi(lower)
  )
}

/**
 * A platform token. A genuine crawler's User-Agent names none of them: the
 * real Googlebot, bingbot, Applebot and DuckDuckBot all say who they are
 * and what they crawl, and none of them pretends to be a Windows laptop.
 */
const PLATFORM = /Windows NT|Macintosh|X11|Linux|Android|iPhone|iPad|CrOS/i

/**
 * True when the User-Agent claims to be a crawler AND claims a platform —
 * which is a scraper wearing the crawler's name, not the crawler.
 */
export const isSpoofedCrawlerUserAgent = (userAgent) => {
  if (!userAgent) return false
  return PLATFORM.test(userAgent)
}

/**
 * The whole verdict for one request: does this count against the crawler
 * check?
 *
 * @param {{ userAgent?: string | null, path?: string | null, status?: number | null }} request
 */
export const isCrawlerFire = ({ userAgent, path, status }) => {
  // A 5xx is the site failing, whoever asked.
  if (typeof status === 'number' && status >= 500) return true
  if (status !== 403) return false
  if (isWafRefusedPath(path)) return false
  if (isNoApiCrawlerRefusal(userAgent, path)) return false
  if (isThrottledCrawlerRefusal(userAgent, path)) return false
  if (isSpoofedCrawlerUserAgent(userAgent)) return false
  return true
}
