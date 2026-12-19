import { existsSync, globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * A server file that imports a plain constant from a `'use client'` module gets
 * a throwing function instead of the value, and nothing complains: /people and
 * /person printed that function's SOURCE into every image URL as `q=function(`.
 * Shared constants belong in a module without the directive.
 *
 * ponytail: only SCREAMING_CASE names through the `@/` alias, which is how this
 * repo writes constants. A server component reached only from client code is
 * still flagged; moving the constant is right there too.
 */
const isClient = (source: string) => /^\s*['"]use client['"]/.test(source)

function clientModule(specifier: string): string | null {
  const base = specifier.replace('@/', '')
  const file = [`${base}.tsx`, `${base}.ts`, `${base}/index.ts`].find((path) =>
    existsSync(path)
  )
  return file && isClient(readFileSync(file, 'utf8')) ? file : null
}

describe('constants across the client boundary', () => {
  it('no server file imports a constant from a client module', () => {
    const files = globSync('{app,components}/**/*.tsx')
    expect(files.length).toBeGreaterThan(100)

    const offenders = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      if (isClient(source)) return []
      return [
        ...source.matchAll(/import \{([^}]*)\} from '(@\/[^']+)'/g),
      ].flatMap(([, names, specifier]) =>
        names
          .split(',')
          .map((name) => name.trim().split(' as ')[0])
          .filter((name) => /^[A-Z][A-Z\d]*_[A-Z\d_]+$/.test(name))
          .filter(() => clientModule(specifier))
          .map((name) => `${file.replaceAll('\\', '/')}: ${name}`)
      )
    })
    expect(offenders).toEqual([])
  })
})
