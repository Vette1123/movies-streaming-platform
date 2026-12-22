import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

describe('cf-waf-setup', () => {
  it('refuses any argument before it touches the live zone', () => {
    const run = spawnSync(
      process.execPath,
      ['scripts/cf-waf-setup.mjs', '--help'],
      // No route out: were the guard missing, this could not reach Cloudflare.
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: 'test',
          CF_ZONE_NAME: 'example.invalid',
          // Read while the module loads, before the guard; CI has no value for it.
          CI_WAF_BYPASS: 'x'.repeat(32),
        },
      }
    )
    expect(run.status).toBe(1)
    expect(run.stderr).toMatch(/takes no arguments/)
    expect(run.stdout).not.toMatch(/Zone:/)
  })
})
