// Decides which URLs a deploy actually changed, so IndexNow is told about
// those and nothing else. Bing asks for changed URLs only; pinging all ~14,800
// sitemap URLs on every deploy trains it to ignore the pings.
//
// Reely is a static export on Cloudflare: the new build is in `out/` BEFORE
// `wrangler deploy` runs, and the previous deploy still serves until it does.
// So the diff has to be computed before the deploy (see scripts/cf-deploy.mjs).
//
// A page's fingerprint is what a search engine indexes: title, meta tags,
// canonical, JSON-LD and visible text. Script/style tags are dropped, so the
// per-build chunk hashes and the RSC payload Next writes into every page do not
// count.
//
// Each build publishes those fingerprints as one file, so the next deploy asks the
// live site for that file instead of ~3,000 pages (106 s of a 7-minute deploy).
import { createHash } from "node:crypto";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { siteHeaders } from "./site-headers.mjs";

export const SITE_HOST = "www.reely.space";
export const BASE_URL = `https://${SITE_HOST}`;
export const INDEXNOW_KEY = "fd71a860ed122d006df9ba7c2c529b88";
// Live-page fetches in flight at once, for the pages the live fingerprint file does not
// hold: all of them when this file changed, normally none. 6 is polite to our own edge.
export const LIVE_FETCH_CONCURRENCY = 6;

const LD_JSON =
  /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/;
const META = /<meta\s[^>]*>/g;
const NOINDEX = /<meta\s[^>]*name="robots"[^>]*content="[^"]*noindex/i;
const CANONICAL = /<link\s[^>]*rel="canonical"[^>]*>/g;

export function pageFingerprint(html) {
  const title = html.match(TITLE)?.[1]?.trim() ?? "";
  // The Worker serves the same tags serialised differently from the static
  // file (`/>` vs `>`, another order, repeats), so compare them as a sorted set.
  const tags = (list) =>
    [...new Set(list.map((t) => t.replace(/\s*\/?>$/, ">")))].sort();
  const metas = tags(
    (html.match(META) ?? []).filter(
      (tag) => !/charSet|name="viewport"|name="next-size-adjust"/i.test(tag),
    ),
  );
  const canonical = tags(html.match(CANONICAL) ?? []);
  const ldJson = [...html.matchAll(LD_JSON)].map((m) => m[1].trim());
  const body = (html.split(/<body[^>]*>/)[1] ?? html)
    .replace(/<(script|style|noscript|template)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [title, ...metas, ...canonical, ...ldJson, body].join("\n");
}

const sha = (text) =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The fingerprints of a build, served from the site root. */
export const HASHES_FILE = "indexnow-pages.json";
// Hashes made by another version of this file say nothing about these pages.
const VERSION = sha(readFileSync(fileURLToPath(import.meta.url), "utf8"));

/** `{ '/movies/1': hash }` of every indexable page of `urls` that `outDir` holds. */
async function builtHashes(urls, outDir) {
  const hashes = {};
  await mapLimit(urls, 32, async (url) => {
    const built = await readBuilt(url, outDir);
    if (built !== null && !NOINDEX.test(built))
      hashes[new URL(url).pathname] = sha(pageFingerprint(built));
  });
  return hashes;
}

/** What the live build published, or {} when it is absent or not comparable. */
async function liveHashes() {
  // The query keeps an edge copy from an earlier deploy out of the comparison.
  const body = await fetchText(`${BASE_URL}/${HASHES_FILE}?at=${Date.now()}`);
  try {
    const { version, pages } = JSON.parse(body);
    return version === VERSION ? pages : {};
  } catch {
    return {};
  }
}

function readBuilt(url, outDir) {
  const route = htmlRouteFor(url);
  if (!route) return null;
  return fs.readFile(path.join(outDir, route), "utf8").catch(() => null);
}

/** `<loc>` values of a sitemap body. */
export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
}

/**
 * Every page URL under a sitemap. `/sitemap.xml` is a <sitemapindex> since
 * the site outgrew one 50,000-URL file (app/sitemap.xml/route.ts): its <loc>s
 * are child sitemaps, not pages, so each is loaded with `load(url)` and read in
 * turn. A plain <urlset> is read as it is. Null when the root or any child
 * cannot be read: half a URL set would look like thousands of removed pages.
 */
export async function expandSitemap(xml, load) {
  if (xml === null || xml === undefined) return null;
  if (!/<sitemapindex[\s>]/.test(xml)) return sitemapUrls(xml);
  const parts = await Promise.all(sitemapUrls(xml).map((url) => load(url)));
  if (parts.some((part) => part === null || part === undefined)) return null;
  return parts.flatMap((part) => sitemapUrls(part));
}

/** Every page URL the live site's sitemap lists, or null if unreadable. */
export async function liveSitemapUrls() {
  return expandSitemap(await fetchText(`${BASE_URL}/sitemap.xml`), fetchText);
}

/** The same for a build in `outDir`: a child's URL maps to its file there. */
export async function builtSitemapUrls(outDir) {
  const read = (file) => fs.readFile(file, "utf8").catch(() => null);
  return expandSitemap(await read(path.join(outDir, "sitemap.xml")), (url) =>
    read(path.join(outDir, new URL(url).pathname)),
  );
}

/**
 * One verdict per URL: 'new' | 'changed' | 'live-unreadable' | null (skip).
 * `built` is null for pages this build does not prerender (the movie/TV detail
 * routes beyond the baked set): their HTML is produced at request time, so from
 * a deploy's point of view they change only by being new to the sitemap.
 */
export function changeReason({ url, liveSitemap, built, live }) {
  // A page that tells engines to leave (the 404 shell a failed TMDB read bakes)
  // is never worth a ping, new or not.
  if (built !== null && NOINDEX.test(built)) return null;
  if (!liveSitemap.has(url)) return "new";
  if (built === null) return null;
  if (live === null) return "live-unreadable";
  return pageFingerprint(built) === pageFingerprint(live) ? null : "changed";
}

/** The static-export file for a page URL: `/` → `index.html`, `/a/b` → `a/b.html`. */
export function htmlRouteFor(url, baseUrl = BASE_URL) {
  if (!url.startsWith(baseUrl)) return null;
  const rest = url.slice(baseUrl.length).replace(/^\/|\/$/g, "");
  return `${rest || "index"}.html`;
}

/** Run `fn` over `items` with at most `limit` in flight. */
export async function mapLimit(items, limit, fn) {
  const out = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return out;
}

async function fetchText(url) {
  // The WAF rate-limits bursts (429/403) and the edge sometimes 5xxs; a page
  // that fails once is retried with a growing pause before it counts as
  // unreadable, so a throttled run does not submit a thousand pages unchanged.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      // Browser UA + the CI pass through the WAF (scripts/lib/site-headers.mjs).
      const res = await fetch(url, { headers: siteHeaders() });
      if (res.ok) return await res.text();
      if (res.status === 404) return null;
      // A WAF refusal does not clear on retry; four tries with pauses across
      // ~1,000 pages is what stalled the deploy for 40 minutes.
      if (res.status === 403) return null;
    } catch {
      // network blip: retry
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  return null;
}

async function diffAgainstLive(urls, liveSitemap, outDir, now, before) {
  const changed = new Map();
  await mapLimit(urls, LIVE_FETCH_CONCURRENCY, async (url) => {
    const { pathname } = new URL(url);
    if (liveSitemap.has(url) && before[pathname]) {
      if (now[pathname] && now[pathname] !== before[pathname])
        changed.set(url, "changed");
      return;
    }
    const built = await readBuilt(url, outDir);
    // A page this build adds has no live copy: asking filed 787 404s against our
    // own site in one deploy (2026-12-21), and changeReason needs no answer.
    const live =
      built !== null && liveSitemap.has(url) ? await fetchText(url) : null;
    const reason = changeReason({ url, liveSitemap, built, live });
    if (reason) changed.set(url, reason);
  });
  return changed;
}

/**
 * The URLs this build changed vs the live site, each with its reason. The new
 * URL set is `out/sitemap.xml` (the static export bakes it); the live set is the
 * sitemap the previous deploy serves right now. `changed` is null when either
 * cannot be read: the caller submits everything and says so. Writes this build's
 * fingerprints into `outDir`, for the next deploy to compare with.
 */
export async function planIndexNow({
  outDir = path.join(process.cwd(), "out"),
} = {}) {
  const [newUrls, liveUrls, before] = await Promise.all([
    builtSitemapUrls(outDir),
    liveSitemapUrls(),
    liveHashes(),
  ]);
  if (newUrls === null)
    return { urls: [], changed: null, why: "out/sitemap.xml missing" };
  const urls = [...new Set(newUrls)].filter((u) => u.startsWith(`${BASE_URL}`));
  const now = await builtHashes(urls, outDir);
  await fs.writeFile(
    path.join(outDir, HASHES_FILE),
    JSON.stringify({ version: VERSION, pages: now }),
  );
  if (liveUrls === null)
    return { urls, changed: null, why: "live sitemap unreadable" };
  const live = new Set(liveUrls);
  const changed = await diffAgainstLive(urls, live, outDir, now, before);
  return { urls, changed };
}

/** POST the URLs to IndexNow in batches of 10,000 (its cap). Returns the count accepted. */
export async function submitIndexNow(urlList) {
  let submitted = 0;
  for (let i = 0; i < urlList.length; i += 10000) {
    const batch = urlList.slice(i, i + 10000);
    try {
      const res = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: SITE_HOST,
          key: INDEXNOW_KEY,
          keyLocation: `${BASE_URL}/${INDEXNOW_KEY}.txt`,
          urlList: batch,
        }),
      });
      if (res.ok || res.status === 202) submitted += batch.length;
      else
        console.warn(`[indexnow] HTTP ${res.status} for ${batch.length} URLs`);
    } catch (err) {
      console.warn(`[indexnow] batch skipped: ${err.message}`);
    }
  }
  return submitted;
}
