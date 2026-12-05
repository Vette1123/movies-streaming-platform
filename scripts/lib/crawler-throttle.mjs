// Wanted crawlers held to a share of their requests (config/crawler-throttle.json).
// One module, two readers: scripts/cf-waf-setup.mjs puts CRAWLER_THROTTLE_EXPR in
// BLOCK_RULE_FIRST, and scripts/lib/crawler-403.mjs stops cf-health grading the
// refusal as an outage. Both read the same JSON, so they cannot disagree.
//
// ponytail: random per-request sampling, not a true rate limit. The free plan has
// one rate-limiting rule (already the site's) and counts per IP, which a crawler
// spread across many IPs never trips. The ceiling: the crawler's own retry rate
// sets the total, we only cap the share that reaches the Worker. Upgrade path is a
// second rate-limiting rule keyed on the user-agent (Pro plan).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const config = JSON.parse(
  fs.readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../config/crawler-throttle.json'
    ),
    'utf8'
  )
)

const UAS = config.userAgents
const NEVER = config.neverThrottled

if (!(config.passPercent >= 1 && config.passPercent <= 100)) {
  throw new Error(
    `config/crawler-throttle.json passPercent must be 1-100, got ${config.passPercent}`
  )
}

/** The WAF clause: block when it returns true. */
export const CRAWLER_THROTTLE_EXPR =
  `(${UAS.map((ua) => `(http.user_agent contains "${ua}")`).join(' or ')})` +
  NEVER.map((p) => ` and not starts_with(http.request.uri.path, "${p}")`).join(
    ''
  ) +
  ` and (http.request.uri.path contains "/__next."` +
  ` or hash_in_range(1, 100, cf.random_seed) gt ${config.passPercent})`

/** True when this 403 could be the throttle, not the site failing. */
export const isThrottledCrawlerRefusal = (userAgent, requestPath) => {
  const lower = (requestPath ?? '').toLowerCase()
  if (NEVER.some((p) => lower.startsWith(p))) return false
  return UAS.some((ua) => (userAgent ?? '').includes(ua))
}
