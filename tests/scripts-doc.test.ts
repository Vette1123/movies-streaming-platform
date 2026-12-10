import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// docs/scripts.md is a hand-written table of every package.json script. A
// table nobody checks drifts the first time a script is added or renamed.
const scriptNames = () =>
  Object.keys(
    JSON.parse(readFileSync('package.json', 'utf8')).scripts as object
  ).sort()

const documentedNames = () =>
  [...readFileSync('docs/scripts.md', 'utf8').matchAll(/^\| `([^`]+)`/gm)]
    .map((match) => match[1])
    .sort()

describe('docs/scripts.md', () => {
  it('lists every package.json script, and nothing that is not one', () => {
    expect(documentedNames()).toEqual(scriptNames())
  })
})
