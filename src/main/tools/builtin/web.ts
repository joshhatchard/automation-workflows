import type { ToolHandler, ToolResult } from '@shared/types'
import { decodeEntities, extractTitle, htmlToText } from '../html-text'
import { asObject, extractUrls, num, str } from '../input'
import { BUILTIN_TOOL_DEFS } from './definitions'
import { readCapped, USER_AGENT, withTimeout, type BuiltinDeps } from './deps'

const MAX_DOWNLOAD = 3 * 1024 * 1024
const DEFAULT_MAX_CHARS = 40_000

export function parseHttpUrl(raw: string | undefined): URL {
  if (!raw) throw new Error('Give a link to fetch.')
  // Accept a picked option like "Title — https://…" or a sentence with a link in it.
  if (/\s/.test(raw.trim())) raw = extractUrls(raw)[0] ?? raw
  let u: URL
  try {
    u = new URL(/^[a-z]+:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`)
  } catch {
    throw new Error(`That isn't a valid link: ${raw}`)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:')
    throw new Error('Only http and https links can be fetched.')
  return u
}

export function webFetchTool(deps: BuiltinDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.web_fetch,
      available: true,
      outputDescription: 'The page title and its readable text (long pages are cut short).'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const url = parseHttpUrl(str(o, 'url'))
      const maxChars = Math.min(Math.max(num(o, 'maxChars') ?? DEFAULT_MAX_CHARS, 500), 200_000)
      ctx.log(`Fetching ${url.href}`)
      const res = await deps.fetch(url.href, {
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5'
        },
        redirect: 'follow',
        signal: withTimeout(ctx.signal, 20_000)
      })
      const type = (res.headers.get('content-type') ?? '').toLowerCase()
      if (!res.ok)
        return {
          ok: false,
          text: '',
          error: `The page answered ${res.status} ${res.statusText}`.trim()
        }
      const textual =
        type === '' || type.includes('text/') || type.includes('json') || type.includes('xml')
      if (!textual)
        return {
          ok: false,
          text: '',
          error: `That link is a ${type.split(';')[0]} file, not a web page. Use Download video or a custom tool for files.`
        }
      const { bytes, truncated: cut } = await readCapped(res, MAX_DOWNLOAD)
      const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
      let title: string | undefined
      let body: string
      if (type.includes('html') || (type === '' && /<html|<body/i.test(raw))) {
        title = extractTitle(raw)
        body = htmlToText(raw)
      } else if (type.includes('json')) {
        try {
          body = JSON.stringify(JSON.parse(raw), null, 2)
        } catch {
          body = raw
        }
      } else body = raw
      const truncated = cut || body.length > maxChars
      if (body.length > maxChars) body = body.slice(0, maxChars) + '\n\n[…cut short]'
      const finalUrl = res.url || url.href
      const header = [title, finalUrl].filter(Boolean).join('\n')
      return {
        ok: true,
        text: `${header}\n\n${body}`.trim(),
        json: { url: url.href, finalUrl, title, status: res.status, truncated, chars: body.length }
      }
    }
  }
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

/** DuckDuckGo wraps result links in a redirect; pull the real address out. */
function unwrapDdgLink(href: string): string | null {
  const h = decodeEntities(href)
  try {
    const u = new URL(h.startsWith('//') ? `https:${h}` : h, 'https://duckduckgo.com')
    if (u.hostname.endsWith('duckduckgo.com')) {
      if (u.pathname.startsWith('/y.js')) return null // ad
      const target = u.searchParams.get('uddg')
      return target ? target : null
    }
    return u.href
  } catch {
    return null
  }
}

/** Parse DuckDuckGo's no-JavaScript results page (html.duckduckgo.com/html). */
export function parseDuckDuckGoHtml(html: string): SearchResult[] {
  const out: SearchResult[] = []
  const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/i).slice(1)
  for (const block of blocks) {
    if (/result--ad\b/.test(block.slice(0, 200))) continue
    const a =
      /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ??
      /<a[^>]+href="([^"]+)"[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(block)
    if (!a) continue
    const url = unwrapDdgLink(a[1] ?? '')
    if (!url) continue
    const sn = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(a|div|td)>/i.exec(block)
    out.push({ title: stripTags(a[2] ?? ''), url, snippet: sn?.[1] ? stripTags(sn[1]) : '' })
  }
  // Same page can repeat a link; keep the first.
  const seen = new Set<string>()
  return out.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)))
}

/** Lite page fallback (lite.duckduckgo.com): links are in table rows. */
export function parseDuckDuckGoLite(html: string): SearchResult[] {
  const out: SearchResult[] = []
  const re =
    /<a[^>]+class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>|<a[^>]+href=['"]([^'"]+)['"][^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/gi
  const snippets = [...html.matchAll(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi)].map(
    (m) => stripTags(m[1] ?? '')
  )
  let i = 0
  for (const m of html.matchAll(re)) {
    const url = unwrapDdgLink(m[1] ?? m[3] ?? '')
    if (url) out.push({ title: stripTags(m[2] ?? m[4] ?? ''), url, snippet: snippets[i] ?? '' })
    i++
  }
  return out
}

export function webSearchTool(deps: BuiltinDeps): ToolHandler {
  return {
    definition: {
      ...BUILTIN_TOOL_DEFS.web_search,
      available: true,
      outputDescription:
        'A numbered list of results: title, link and a short snippet. Uses DuckDuckGo, no key needed.'
    },
    async execute(input, ctx): Promise<ToolResult> {
      const o = asObject(input)
      const query = str(o, 'query')
      if (!query) return { ok: false, text: '', error: 'Give something to search for.' }
      const limit = Math.min(Math.max(Math.round(num(o, 'limit') ?? 8), 1), 25)
      ctx.log(`Searching the web for “${query}”`)
      const headers = {
        'user-agent': USER_AGENT,
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'text/html'
      }
      const body = new URLSearchParams({ q: query, kl: str(o, 'region') ?? 'wt-wt' }).toString()
      let results: SearchResult[] = []
      let blocked = false
      for (const [endpoint, parse] of [
        ['https://html.duckduckgo.com/html/', parseDuckDuckGoHtml],
        ['https://lite.duckduckgo.com/lite/', parseDuckDuckGoLite]
      ] as const) {
        const res = await deps.fetch(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: withTimeout(ctx.signal, 15_000)
        })
        const html = await res.text()
        results = parse(html)
        if (results.length) break
        if (res.status === 202 || /anomaly|captcha|unusual traffic/i.test(html)) blocked = true
      }
      if (!results.length)
        return blocked
          ? {
              ok: false,
              text: '',
              error:
                'DuckDuckGo asked to check this is a person, so the search was blocked. Try again in a minute.'
            }
          : { ok: true, text: `No results for “${query}”.`, json: { query, results: [] } }
      results = results.slice(0, limit)
      const text = results
        .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`)
        .join('\n\n')
      return { ok: true, text, json: { query, results } }
    }
  }
}
