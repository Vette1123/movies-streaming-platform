import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Opening search or the menu recomputed the style of every element on the page
// inside the tap, because Radix writes two INHERITED properties on <body>.
// styles/globals.css keeps both from reaching the page; `pnpm tap:probe`
// measures the result in a real browser.
const css = readFileSync('styles/globals.css', 'utf8').replace(/\s+/g, ' ')

describe('opening an overlay does not restyle the page', () => {
  it('body keeps pointer-events: auto against the inline none', () => {
    expect(css).toContain('body { pointer-events: auto !important; }')
  })

  it('one fixed layer blocks the page instead, above the header', () => {
    expect(css).toMatch(
      /body\[data-scroll-locked\]::before { content: ''; position: fixed; inset: 0; z-index: 50; }/
    )
  })

  // They sit above every overlay and used to inherit the body's none: a tap on
  // the install prompt over the open menu must still reach the menu.
  it('the install prompt does not cover an open panel', () => {
    expect(css).toContain(
      'body[data-scroll-locked] .pwa-install-prompt { visibility: hidden; transition: none; }'
    )
  })

  it('the install prompt and toasts stay untappable over an overlay', () => {
    expect(css).toContain(
      'body[data-scroll-locked] :is(.pwa-install-prompt, [data-sonner-toaster]) { pointer-events: none; }'
    )
  })

  it('the scroll-lock variable is not inherited', () => {
    expect(css).toMatch(
      /@property --removed-body-scroll-bar-size { syntax: '\*'; inherits: false; }/
    )
  })

  // The names above are the libraries' own. An upgrade that renames either one
  // would bring the cost back with nothing else failing.
  it('the libraries still write what these rules answer', () => {
    const from = (pkg: string, base: string) =>
      require.resolve(pkg, { paths: [base] })
    const dialog = from('@radix-ui/react-dialog', process.cwd())
    const layer = readFileSync(
      from('@radix-ui/react-dismissable-layer', dialog),
      'utf8'
    )
    expect(layer).toContain('body.style.pointerEvents = "none"')
    const bar = from(
      'react-remove-scroll-bar',
      from('react-remove-scroll', dialog)
    )
    const constants = readFileSync(
      bar.replace(/index\.js$/, 'constants.js'),
      'utf8'
    )
    expect(constants).toContain("'--removed-body-scroll-bar-size'")
  })
})
