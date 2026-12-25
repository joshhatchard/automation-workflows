import { describe, expect, it } from 'vitest'
import { decodeEntities, extractTitle, htmlToText } from './html-text'

describe('htmlToText', () => {
  it('keeps readable text and drops scripts, styles and nav', () => {
    const html = `<html><head><title>Hooks &amp; scripts</title><style>p{}</style></head>
      <body><nav>Home | About</nav><h1>Best hooks</h1><p>Open with a <b>question</b>.</p>
      <ul><li>One</li><li>Two</li></ul><script>alert(1)</script></body></html>`
    const text = htmlToText(html)
    expect(text).toContain('# Best hooks')
    expect(text).toContain('Open with a question .')
    expect(text).toContain('• One')
    expect(text).not.toMatch(/alert|p\{\}|Home \| About/)
    expect(extractTitle(html)).toBe('Hooks & scripts')
  })

  it('decodes named and numeric entities', () => {
    expect(decodeEntities('&lt;a&gt; &#39;x&#39; &#x2014; &nbsp;&bogus;')).toBe(
      "<a> 'x' — \u0020&bogus;"
    )
  })
})
