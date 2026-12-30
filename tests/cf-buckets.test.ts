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

  // The whole unclassified column on 2026-12-23 (429 in 24h): a sixth wordlist.
  it.each([
    '/api',
    '/api/',
    '/api/v1/models',
    '/api/v1/system/env-dump',
    '/api/status',
    '/api/channel/',
    '/api/user/self',
    '/api/auth/providers',
    '/console/api/workspaces/current/model-providers',
    '/v1/models',
    '/model/info',
    '/data/one-api.db',
    '/webui.db',
    '/openapi.json',
    '/.mcp.json',
    '/.claude.json',
    '/.claude/settings.local.json',
    '/service_account.json',
    '/service-account.json',
    '/.dev.vars',
    '/compose.yml',
    '/helm/values.yaml',
    '/uploads',
    '/dump',
    '/.well-known/openid-configuration',
  ])('files the AI-gateway/admin probe %s', (path) => {
    expect(bucketFor(row(path))).toMatch(/bot: /)
  })

  it.each([
    '/api/filter',
    '/api/search',
    '/api/popular',
    '/api/season-details',
    '/api/library/ingest',
    '/api/match/room',
    '/api/pro/trial/release',
    '/api/watch-providers',
    '/api/media/550',
    '/logs/today',
    '/data/550',
  ])('keeps a failing real or unknown route %s in sight', (path) => {
    expect(bucketFor(row(path))).toBeUndefined()
  })

  // Most of the unclassified column on 2026-12-29: one scanner, five paths.
  it.each([
    '/adb_hide_css',
    '/officialsite',
    '/manyvoices',
    '/manyvoices/zh',
    '/Alvin9999/https/fanfan1.net/daohang',
  ])('files %s as a wordlist probe', (path) => {
    expect(bucketFor(row(path))).toMatch(/wordlist/)
  })

  it.each(['/m/02yylz', '/g/1237k7yt', '/en/star_trek_the_original_series'])(
    'files %s as a Freebase id read out of old page data',
    (path) => {
      expect(bucketFor(row(path))).toMatch(/Freebase/)
    }
  )

  it.each(['/private', '/Login', '/Pipfile.lock', '/.git.bak/reconx-f0f40d6f'])(
    'files the scanner path %s',
    (path) => {
      expect(bucketFor(row(path))).toMatch(/^bot: /)
    }
  )

  it('leaves a lower-case login and short routes alone', () => {
    expect(bucketFor(row('/login'))).toBeUndefined()
    expect(bucketFor(row('/en'))).toBeUndefined()
    expect(bucketFor(row('/m/match'))).toBeUndefined()
  })

  it('does not swallow real pages that share a word with the wordlist', () => {
    expect(bucketFor(row('/movies/actuator'))).toBeUndefined()
    expect(bucketFor(row('/tv/550/parameters'))).toBeUndefined()
    expect(bucketFor(row('/movies/aaa9'))).toBeUndefined()
    expect(bucketFor(row('/getcmd/x'))).toBeUndefined()
    expect(bucketFor(row('/person/1780975'))).toBeUndefined()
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

  // The whole unclassified column on 2026-12-25: a sixth wordlist.
  it.each([
    '/bitbucket-pipelines.yml',
    '/GoogleService-Info.plist',
    '/cgi-bin/printenv.pl',
    '/web.config',
    '/prisma/schema.prisma',
    '/.chef/config.rb',
    '/config.rb',
    '/host.json',
    '/app/settings.py',
    '/azure-pipelines.yml',
    '/gitlab-ci.yml',
    '/config.properties',
    '/env.dev.js',
    '/.idea/httpRequests/http-client.cookies',
    '/api/requestlogs',
  ])('files the sixth wordlist path %s', (path) => {
    expect(bucketFor(row(path))).toBeDefined()
  })

  // 2026-12-26: 84 requests guessing where another site keeps its icon.
  it.each([
    '/theme/Bob-Theme-Argon/favicon.ico',
    '/themes/custom/ahaspeed/favicon.ico',
    '/details/images/favicon.ico',
    '/images/favicon-196x196.png',
    '/favicon.ico.png',
    '/img/logo_512.png',
    '/imgs/logox.png',
  ])('files the icon guess %s', (path) => {
    expect(bucketFor(row(path))).toMatch(/icon/)
  })

  it('leaves our own icons unclassified, where a 404 is a real failure', () => {
    expect(bucketFor(row('/favicon.ico'))).toBeUndefined()
    expect(bucketFor(row('/apple-touch-icon.png'))).toBeUndefined()
    expect(bucketFor(row('/personal-logo.webp'))).toBeUndefined()
  })

  // 2026-12-30: one scanner replaying paths it read out of our scripts.
  it.each([
    '/graphql',
    '/i/v1/logs',
    '/api/settings',
    '/register',
    '/.pypirc',
    '/.netrc',
    '/_next/build-manifest.json',
    '/_next/routes-manifest.json',
  ])('files the scanner path %s', (path) => {
    expect(bucketFor(row(path))).toMatch(/guess/)
  })

  it('leaves a refused account request unclassified: it may be a real one', () => {
    expect(bucketFor(row('/api/gifts', 401))).toBeUndefined()
    expect(bucketFor(row('/api/push/pending', 401))).toBeUndefined()
  })

  it('leaves a real route unclassified', () => {
    expect(bucketFor(row('/movies/550'))).toBeUndefined()
    expect(bucketFor(row('/tv-shows/253'))).toBeUndefined()
  })
})
