import { describe, expect, it } from 'vitest'

import { bucketFor } from '../scripts/lib/cf-buckets.mjs'

const row = (clientRequestPath: string, edgeResponseStatus = 404) => ({
  clientRequestPath,
  clientRequestHTTPHost: 'www.reely.space',
  edgeResponseStatus,
})

describe('cf-health eyeball 4xx buckets', () => {
  it("files the relay canary's deliberate bad ticket request", () => {
    expect(bucketFor(row('/api/pro/ticket', 400))).toMatch(/canary/)
  })

  it('leaves any other ticket refusal unclassified', () => {
    expect(bucketFor(row('/api/pro/ticket', 401))).toBeUndefined()
    expect(bucketFor(row('/api/pro/ticket', 402))).toBeUndefined()
  })

  it.each([
    '/.npmrc',
    '/backup.tar.gz',
    '/backup.zip',
    '/backup.rar',
    '/production.log',
    '/logs/error.log',
    '/.hg/hgrc',
    '/config.py',
    '/node_modules/.package-lock.json',
    '/auth.json',
    '/docker-compose.production.yml',
    '/yarn.lock',
    '/config.json.save',
    '/var/task/amplify.yaml',
    '/config.local.json',
    '/CVS/Root',
    '/.gitmodules',
    '/vendor',
    '/env.backup',
  ])('files the scanner path %s', (path) => {
    expect(bucketFor(row(path))).toBeDefined()
  })

  it("files the player's no-stream answer, not its failure", () => {
    const resolve = (status: number) => ({
      clientRequestPath: '/api/stream/resolve',
      clientRequestHTTPHost: 'play.reely.space',
      edgeResponseStatus: status,
    })
    expect(bucketFor(resolve(404))).toMatch(/no stream/)
    expect(bucketFor(resolve(400))).toBeUndefined()
  })

  it('leaves a real route unclassified', () => {
    expect(bucketFor(row('/movies/550'))).toBeUndefined()
    expect(bucketFor(row('/en/star_trek_the_original_series'))).toBeUndefined()
  })
})
