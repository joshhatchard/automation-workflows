import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import { api } from '@/lib/api'

/** Tailwind styles for rendered markdown (no typography plugin needed). */
const components: Components = {
  h1: (p) => <h1 className="mt-3 mb-2 text-[1.35em] font-semibold first:mt-0" {...p} />,
  h2: (p) => <h2 className="mt-3 mb-1.5 text-[1.2em] font-semibold first:mt-0" {...p} />,
  h3: (p) => <h3 className="mt-2.5 mb-1 text-[1.05em] font-semibold first:mt-0" {...p} />,
  h4: (p) => <h4 className="mt-2 mb-1 font-semibold first:mt-0" {...p} />,
  p: (p) => <p className="my-1.5 leading-relaxed text-fg-2" {...p} />,
  ul: (p) => <ul className="my-1.5 list-disc pl-5 text-fg-2" {...p} />,
  ol: (p) => <ol className="my-1.5 list-decimal pl-5 text-fg-2" {...p} />,
  li: (p) => <li className="my-0.5" {...p} />,
  blockquote: (p) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-fg-3 italic" {...p} />
  ),
  code: (p) => <code className="rounded bg-panel-2 px-1 font-mono text-[0.92em]" {...p} />,
  pre: (p) => (
    <pre className="my-2 overflow-x-auto rounded bg-panel-2 p-2 font-mono text-[0.92em]" {...p} />
  ),
  hr: () => <hr className="my-3 border-border" />,
  strong: (p) => <strong className="font-semibold text-fg" {...p} />,
  // Links open in the browser through main, never inside the app window.
  a: ({ href, children }) => (
    <a
      href={href}
      className="text-accent underline underline-offset-2"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (href && /^https?:\/\//.test(href)) void api.app.openExternal(href)
      }}
    >
      {children}
    </a>
  ),
  // Never load remote images from model output.
  img: ({ alt }) => <span className="text-fg-3">[image{alt ? `: ${alt}` : ''}]</span>
}

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown components={components} skipHtml>
      {text}
    </ReactMarkdown>
  )
}
