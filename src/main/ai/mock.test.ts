import { describe, expect, it } from 'vitest'
import { MockProvider } from './providers/mock'

describe('MockProvider', () => {
  it('returns JSON that follows the schema', async () => {
    const p = new MockProvider()
    const events = []
    for await (const e of p.run(
      {
        prompt: 'x',
        outputFormat: 'json',
        jsonSchema: {
          type: 'object',
          properties: {
            reels: {
              type: 'array',
              items: { type: 'object', properties: { url: { type: 'string' } } }
            }
          }
        }
      },
      { signal: new AbortController().signal }
    ))
      events.push(e)
    const done = events.at(-1)
    expect(done?.type).toBe('done')
    if (done?.type === 'done')
      expect(done.json).toEqual({ reels: [{ url: 'example' }, { url: 'example' }] })
  })
})
