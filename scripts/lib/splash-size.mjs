// The size a launch-screen href declares in its name (`…-1170x2532.png?v=2`).
// Its own module so a test can feed it hrefs without fetching production.

/** `[width, height]`, or `[undefined, undefined]` when the name declares none. */
export function declaredSize(href) {
  const [, width, height] = /-(\d+)x(\d+)\.png(?:\?|$)/.exec(href) ?? []
  return width ? [Number(width), Number(height)] : [undefined, undefined]
}
