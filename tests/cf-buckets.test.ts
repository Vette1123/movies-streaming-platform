import { describe, expect, it } from 'vitest'

import people from '../data/people.json'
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

  it('files a person id with no page, and keeps a listed one as an alarm', () => {
    expect(bucketFor(row('/person/999999999'))).toMatch(/person id/)
    expect(bucketFor(row(`/person/${people[0].id}`))).toBeUndefined()
    expect(bucketFor(row('/person/999999999', 410))).toBeUndefined()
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

  // The whole unclassified column on 2026-12-13: a fourth wordlist.
  it.each([
    '/.bash_history',
    '/.irb_history',
    '/.psql_history',
    '/.zsh_history',
    '/.bzr/branch/branch.conf',
    '/.circleci/ssh-config',
    '/.config/gcloud/configurations/config_default',
    '/.drone.yml',
    '/.editorconfig',
    '/.flowconfig',
    '/.htpasswd',
    '/.my.cnf',
    '/.nuget/nuget.config',
    '/nuget.config',
    '/Procfile',
    '/_profiler',
    '/amplifyconfiguration.json',
    '/appsettings.Production.json',
    '/backups',
    '/config',
    '/config.prod.ini',
    '/config.toml',
    '/core',
    '/database.sqlite',
    '/db.sqlite',
    '/elmah.axd',
    '/env',
    '/env.js',
    '/error_log',
    '/google-services.json',
    '/mysql.sql.gz',
    '/redis.conf',
    '/robomongo.json',
  ])('files the dotfile/dump/server-config probe %s', (path) => {
    expect(bucketFor(row(path))).toMatch(/wordlist/)
  })

  it.each(['/getcmd', '/aaa9', '/aab9'])(
    'files the IoT botnet probe %s',
    (path) => {
      expect(bucketFor(row(path))).toMatch(/IoT/)
    }
  )

  // The whole unclassified column on 2026-12-16 (196 in 24h): a fifth wordlist.
  it.each([
    '/app.config',
    '/ftpsync.settings',
    '/actuator/env',
    '/configprops',
    '/_profiler/phpinfo',
    '/parameters.yml',
    '/.dockercfg',
    '/config.staging.js',
    '/_darcs/prefs/binaries',
    '/.travis.yml',
    '/.gitlab-ci.yml',
    '/config.php~',
  ])('files the config/CI scanner probe %s', (path) => {
    expect(bucketFor(row(path))).toMatch(/wordlist/)
  })

  it('does not swallow real pages that share a word with the wordlist', () => {
    expect(bucketFor(row('/movies/actuator'))).toBeUndefined()
    expect(bucketFor(row('/tv/550/parameters'))).toBeUndefined()
    expect(bucketFor(row('/movies/aaa9'))).toBeUndefined()
    expect(bucketFor(row('/getcmd/x'))).toBeUndefined()
    expect(bucketFor(row(`/person/${people[1].id}`))).toBeUndefined()
    expect(bucketFor(row('/collection/4689'))).toBeUndefined()
    expect(bucketFor(row('/movies/550/core'))).toBeUndefined()
    expect(bucketFor(row('/genre/history'))).toBeUndefined()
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
