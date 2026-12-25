import { ExternalLink, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import type { ArtifactRef } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { Chip, Pre } from '../ui'

const TEXT_KINDS = new Set(['text', 'markdown', 'json'])

/**
 * Files a step produced. Simple fallback until the Library's ArtifactPreview
 * lands; swap the preview body for <ArtifactPreview> then.
 */
export function ArtifactList({ artifacts }: { artifacts: ArtifactRef[] }) {
  if (artifacts.length === 0) return null
  return (
    <ul className="space-y-1.5">
      {artifacts.map((a) => (
        <ArtifactRow key={a.id} artifact={a} />
      ))}
    </ul>
  )
}

function ArtifactRow({ artifact }: { artifact: ArtifactRef }) {
  const [open, setOpen] = useState(false)
  const [content, setContent] = useState<{ text?: string; url?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canPreview =
    TEXT_KINDS.has(artifact.kind) || ['image', 'video', 'audio'].includes(artifact.kind)

  const toggle = async () => {
    const next = !open
    setOpen(next)
    if (next && !content) {
      try {
        setContent(await api.artifacts.read(artifact.id))
      } catch (e) {
        setError((e as Error).message)
      }
    }
  }

  return (
    <li className="rounded-md border border-border">
      <div className="flex items-center gap-1.5 px-2 py-1">
        <button
          className="min-w-0 flex-1 truncate text-left text-xs text-fg disabled:cursor-default"
          disabled={!canPreview}
          aria-expanded={open}
          onClick={() => void toggle()}
        >
          {artifact.name}
        </button>
        <Chip>{artifact.kind}</Chip>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Open ${artifact.name}`}
          title="Open"
          onClick={() => void api.artifacts.open(artifact.id)}
        >
          <ExternalLink className="size-3" />
        </Button>
        {artifact.kind !== 'link' && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Show ${artifact.name} in folder`}
            title="Show in folder"
            onClick={() => void api.artifacts.reveal(artifact.id)}
          >
            <FolderOpen className="size-3" />
          </Button>
        )}
      </div>
      {open && (
        <div className="border-t border-border p-2">
          {error && <p className="text-[11px] text-err">{error}</p>}
          {!error && !content && <p className="text-[11px] text-fg-3">Loading…</p>}
          {content?.text !== undefined && <Pre>{content.text}</Pre>}
          {content?.url && artifact.kind === 'image' && (
            <img src={content.url} alt={artifact.name} className="max-h-60 rounded" />
          )}
          {content?.url && artifact.kind === 'video' && (
            <video src={content.url} controls className="max-h-60 w-full rounded" />
          )}
          {content?.url && artifact.kind === 'audio' && (
            <audio src={content.url} controls className="w-full" />
          )}
        </div>
      )}
    </li>
  )
}
