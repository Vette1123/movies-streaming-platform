// Splits an exported fallback shell into the static pieces the Worker joins
// around its own text, so the usual path parses no HTML. Pure, so the split is a
// test (tests/shell-template.test.ts) and not something a deploy discovers.

// An empty element the Worker writes a title's own words into:
// `<h1 … data-shell-text="title"></h1>` (app/media-fallback/page.tsx).
const SLOT = /<(h1|p|div)\b[^>]*\bdata-shell-text="([a-z]+)"[^>]*>(?=<\/\1>)/g

/**
 * The words each shell shows before React runs, in document order. Named here
 * so a slot that goes missing, or moves, stops the build.
 */
export const SHELL_SLOTS = {
  'media-fallback.html': ['title', 'tagline', 'facts', 'overview'],
}

/** Cut the body after every slot's opening tag. */
function splitBody(file, body) {
  const slots = [...body.matchAll(SLOT)]
  const names = slots.map((slot) => slot[2])
  const wanted = SHELL_SLOTS[file] ?? []
  const marked = body.split('data-shell-text=').length - 1
  if (names.join() !== wanted.join() || marked !== wanted.length) {
    throw new Error(
      `${file}: text slots are [${names}] over ${marked} markers, expected [${wanted}]`
    )
  }
  const cuts = slots.map((slot) => slot.index + slot[0].length)
  return {
    slots: names,
    body: [0, ...cuts].map((from, i) => body.slice(from, cuts[i])),
  }
}

/**
 * head … <title>│heading│</title> … │meta + JSON-LD│</head> … <body>│SEO block│
 * … <h1>│title│</h1> … <p>│overview│</p> …
 *
 * Every step asserts: a silently mis-split shell would serve a broken page for
 * every id the build did not prerender.
 */
export function splitShell(file, html) {
  // Strip the shell's own metadata. HTMLRewriter used to do this per request
  // for one reason: it appends to <head>, so the generic site-level tags
  // survived AHEAD of the injected ones, and an unfurler reads the first
  // occurrence — every shared tail link showed "Reely — Movie & TV Show
  // Tracker" with the default OG image.
  const stripped = html
    .replace(/<meta[^>]+property="og:[^"]*"[^>]*>/g, '')
    .replace(/<meta[^>]+name="twitter:[^"]*"[^>]*>/g, '')
    .replace(/<meta[^>]+name="description"[^>]*>/g, '')
    .replace(/<link[^>]+rel="canonical"[^>]*>/g, '')
    // The robots meta especially. app/media-fallback/layout.tsx sets
    // `noindex, nofollow` so the bare /media-fallback URL stays out of the
    // index — correct for that URL, and catastrophic for the pages built
    // from it: the Worker serves this HTML as the REAL /movies/<id>, so
    // every detail page outside the prerendered set was telling Google not
    // to index it. That is Search Console's "Excluded by 'noindex' tag".
    // The static asset keeps its own tag; only the Worker's copy loses it,
    // and metaTags() puts `index, follow` back.
    .replace(/<meta[^>]+name="robots"[^>]*>/g, '')

  if (/property="og:|name="twitter:|name="robots"/.test(stripped)) {
    throw new Error(`${file}: og/twitter/robots tags survived the strip`)
  }

  const title = stripped.match(/<title>.*?<\/title>/s)
  const headEnd = stripped.indexOf('</head>')
  const bodyOpen = stripped.match(/<body[^>]*>/)
  if (!title || headEnd === -1 || !bodyOpen) {
    throw new Error(
      `${file}: expected <title>, </head> and <body> (title=${!!title} head=${headEnd !== -1} body=${!!bodyOpen})`
    )
  }

  const titleStart = title.index
  const titleEnd = titleStart + title[0].length
  const bodyEnd = bodyOpen.index + bodyOpen[0].length

  if (!(titleEnd <= headEnd && headEnd < bodyEnd)) {
    throw new Error(`${file}: <title>, </head>, <body> are out of order`)
  }

  return {
    // …<title>
    beforeTitle: stripped.slice(0, titleStart) + '<title>',
    // </title>…(rest of head)
    afterTitle: '</title>' + stripped.slice(titleEnd, headEnd),
    // </head>…<body …>
    afterHead: stripped.slice(headEnd, bodyEnd),
    // (rest of document), cut where the Worker writes a slot's text
    ...splitBody(file, stripped.slice(bodyEnd)),
  }
}
