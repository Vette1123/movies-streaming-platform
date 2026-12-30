const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

// One pass, not four. Identical output to the chained `.replace()` calls this
// replaced: `&` is still handled first, because a single scan can never
// re-escape an entity it just wrote. Every fallback page calls this on its
// heading and description twice each, plus once per link in the directory, and
// the fallback path is 96% of the Worker's invocations.
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"]/g, (char) => HTML_ESCAPES[char])
