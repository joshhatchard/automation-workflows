import { describe, expect, it } from 'vitest'
import { webFetchTool, webSearchTool, parseDuckDuckGoHtml } from './builtin/web'
import { runProcess } from './exec'
import { fakeFetch, makeCtx, NO_BINS } from './test-utils'

const deps = (f: typeof fetch) => ({
  bins: NO_BINS,
  fetch: f,
  run: runProcess,
  platform: 'darwin' as const
})

const DDG = `
<div class="result results_links results_links_deep web-result ">
  <div class="links_main links_deep result__body">
    <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fhooks&amp;rut=abc">Great <b>hooks</b> for reels</a></h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">Start with a <b>bold</b> claim &amp; a face.</a>
  </div>
</div>
<div class="result results_links result--ad ">
  <a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=ads.com">An ad</a>
</div>
<div class="result results_links web-result ">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="https://second.example.org/page">Second</a></h2>
  <a class="result__snippet">Snippet two</a>
</div>`

describe('web_search', () => {
  it('parses DuckDuckGo results, unwraps links and skips ads', () => {
    expect(parseDuckDuckGoHtml(DDG)).toEqual([
      {
        title: 'Great hooks for reels',
        url: 'https://example.com/hooks',
        snippet: 'Start with a bold claim & a face.'
      },
      { title: 'Second', url: 'https://second.example.org/page', snippet: 'Snippet two' }
    ])
  })

  it('returns a numbered list and respects limit', async () => {
    const { fetch, calls } = fakeFetch(
      () => new Response(DDG, { headers: { 'content-type': 'text/html' } })
    )
    const { ctx } = await makeCtx()
    const res = await webSearchTool(deps(fetch)).execute({ query: 'reel hooks', limit: 1 }, ctx)
    expect(res.ok).toBe(true)
    expect(res.text).toBe(
      '1. Great hooks for reels\n   https://example.com/hooks\n   Start with a bold claim & a face.'
    )
    expect(calls[0]?.url).toBe('https://html.duckduckgo.com/html/')
    expect(String(calls[0]?.init?.body)).toContain('q=reel+hooks')
  })

  it('says so when DuckDuckGo blocks the request', async () => {
    const { fetch } = fakeFetch(
      () => new Response('<form id="challenge-form">anomaly</form>', { status: 202 })
    )
    const { ctx } = await makeCtx()
    const res = await webSearchTool(deps(fetch)).execute({ query: 'x' }, ctx)
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/blocked/)
  })
})

describe('web_fetch', () => {
  it('returns the title and readable text', async () => {
    const { fetch } = fakeFetch(
      () =>
        new Response('<title>Hi</title><p>Hello <i>there</i></p>', {
          headers: { 'content-type': 'text/html; charset=utf-8' }
        })
    )
    const { ctx } = await makeCtx()
    const res = await webFetchTool(deps(fetch)).execute({ url: 'example.com' }, ctx)
    expect(res.ok).toBe(true)
    expect(res.text).toContain('Hi')
    expect(res.text).toContain('Hello there')
    expect((res.json as { url: string }).url).toBe('https://example.com/')
  })

  it('cuts long pages short', async () => {
    const { fetch } = fakeFetch(
      () => new Response('a'.repeat(5000), { headers: { 'content-type': 'text/plain' } })
    )
    const { ctx } = await makeCtx()
    const res = await webFetchTool(deps(fetch)).execute(
      { url: 'https://x.test', maxChars: 1000 },
      ctx
    )
    expect(res.text).toContain('[…cut short]')
    expect((res.json as { truncated: boolean }).truncated).toBe(true)
  })

  it('refuses non-web links and binary files', async () => {
    const { fetch } = fakeFetch(
      () => new Response('x', { headers: { 'content-type': 'video/mp4' } })
    )
    const { ctx } = await makeCtx()
    await expect(
      webFetchTool(deps(fetch)).execute({ url: 'file:///etc/passwd' }, ctx)
    ).rejects.toThrow(/http/)
    const res = await webFetchTool(deps(fetch)).execute({ url: 'https://x.test/a.mp4' }, ctx)
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/video\/mp4/)
  })
})

describe('web_fetch with a picked option', () => {
  it('fetches the link inside "Title — url"', async () => {
    const { fetch, calls } = fakeFetch(
      () => new Response('ok', { headers: { 'content-type': 'text/plain' } })
    )
    const { ctx } = await makeCtx()
    const res = await webFetchTool(deps(fetch)).execute(
      { url: 'Best hooks guide — https://guide.test/hooks' },
      ctx
    )
    expect(res.ok).toBe(true)
    expect(calls[0]?.url).toBe('https://guide.test/hooks')
  })
})
