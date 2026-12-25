import { describe, expect, it } from 'vitest'
import { childEnv, findBinary } from './find-binary'

const execs = (paths: string[]) => async (p: string) => paths.includes(p)

describe('findBinary', () => {
  it('uses the configured path when it is an executable', async () => {
    const found = await findBinary('claude', {
      configuredPath: '/custom/claude',
      env: { PATH: '/usr/bin' },
      platform: 'darwin',
      home: '/Users/j',
      isExecutable: execs(['/custom/claude', '/usr/bin/claude'])
    })
    expect(found).toBe('/custom/claude')
  })

  it('expands ~ in the configured path', async () => {
    const found = await findBinary('claude', {
      configuredPath: '~/bin/claude',
      env: { PATH: '' },
      platform: 'darwin',
      home: '/Users/j',
      isExecutable: execs(['/Users/j/bin/claude'])
    })
    expect(found).toBe('/Users/j/bin/claude')
  })

  it('searches PATH, then the folders a GUI app misses on macOS', async () => {
    const opts = {
      env: { PATH: '/usr/bin:/bin' },
      platform: 'darwin' as const,
      home: '/Users/j'
    }
    expect(await findBinary('claude', { ...opts, isExecutable: execs(['/bin/claude']) })).toBe(
      '/bin/claude'
    )
    expect(
      await findBinary('claude', { ...opts, isExecutable: execs(['/Users/j/.local/bin/claude']) })
    ).toBe('/Users/j/.local/bin/claude')
    expect(
      await findBinary('codex', { ...opts, isExecutable: execs(['/opt/homebrew/bin/codex']) })
    ).toBe('/opt/homebrew/bin/codex')
    expect(await findBinary('codex', { ...opts, isExecutable: execs([]) })).toBeNull()
  })

  it('falls back to PATH when the configured path is wrong', async () => {
    const found = await findBinary('claude', {
      configuredPath: '/nope/claude',
      env: { PATH: '/usr/local/bin' },
      platform: 'linux',
      home: '/home/j',
      isExecutable: execs(['/usr/local/bin/claude'])
    })
    expect(found).toBe('/usr/local/bin/claude')
  })

  it('prefers .exe over .cmd on Windows', async () => {
    const found = await findBinary('claude', {
      env: { PATH: 'C:\\tools', PATHEXT: '.COM;.EXE;.BAT;.CMD' },
      platform: 'win32',
      home: 'C:\\Users\\j',
      isExecutable: async (p) => p.endsWith('claude.exe') || p.endsWith('claude.cmd')
    })
    expect(found?.endsWith('claude.exe')).toBe(true)
  })
})

describe('childEnv', () => {
  it('puts the binary folder and the usual install folders on PATH', () => {
    const env = childEnv(
      '/Users/j/.local/bin/claude',
      { PATH: '/usr/bin', HOME: '/Users/j' },
      'darwin',
      '/Users/j'
    )
    const parts = env.PATH!.split(':')
    expect(parts[0]).toBe('/Users/j/.local/bin')
    expect(parts).toContain('/usr/bin')
    expect(parts).toContain('/opt/homebrew/bin')
    expect(env.HOME).toBe('/Users/j')
  })
})
