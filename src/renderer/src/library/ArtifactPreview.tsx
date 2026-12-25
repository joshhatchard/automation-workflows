import {
  ExternalLink,
  File,
  FileJson,
  FileText,
  Image,
  Link2,
  Music,
  Play,
  Video
} from 'lucide-react'
import type { Artifact, ArtifactKind } from '@shared/types'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Markdown } from './markdown'
import { hostOf, prettyJson } from './model'
import { useArtifactContent } from './use-artifact-content'

/** Fades the bottom of clipped text in cards. */
const FADE = '[mask-image:linear-gradient(to_bottom,black_65%,transparent)]'

export type PreviewVariant = 'card' | 'full'

export interface ArtifactPreviewProps {
  artifact: Artifact
  /** card: a compact, non-interactive thumbnail. full: the whole thing, with players. */
  variant?: PreviewVariant
  className?: string
}

export const KIND_ICON: Record<ArtifactKind, typeof File> = {
  text: FileText,
  markdown: FileText,
  json: FileJson,
  image: Image,
  video: Video,
  audio: Music,
  file: File,
  link: Link2
}

/**
 * Preview of one output: rendered markdown, text, pretty JSON, image, video or
 * audio player, or a link card. Reused by the inspector and the run panel.
 */
export function ArtifactPreview({ artifact, variant = 'full', className }: ArtifactPreviewProps) {
  const card = variant === 'card'
  const k = artifact.kind
  // Cards show the stored text preview when there is one, so the grid doesn't read every file.
  const useStored = card && (k === 'text' || k === 'markdown' || k === 'json') && !!artifact.preview
  const needsRead = k !== 'link' && k !== 'file' && !(card && k === 'audio') && !useStored
  const state = useArtifactContent(artifact, needsRead)

  const box = cn('relative overflow-hidden', card ? 'h-full w-full' : 'w-full', className)

  if (k === 'link') return <LinkPreview artifact={artifact} card={card} className={box} />
  if (k === 'file') return <Placeholder kind={k} label={artifact.mimeType} className={box} />
  // Cards aren't interactive, so audio shows a quiet icon; the full view has the player.
  if (card && k === 'audio') return <Placeholder kind={k} label="Audio" className={box} />

  if (!useStored && state.status !== 'ready') {
    return (
      <Placeholder
        kind={k}
        label={state.status === 'error' ? state.message : 'Loading…'}
        className={box}
        tone={state.status === 'error' ? 'error' : 'muted'}
      />
    )
  }
  const content = state.status === 'ready' ? state.content : { text: artifact.preview }

  switch (k) {
    case 'markdown':
      return (
        <div className={cn(box, card && FADE)} data-testid="preview-markdown">
          <div className={cn('select-text', card ? 'p-3 text-[11px]' : 'p-4 text-[13px]')}>
            <Markdown text={content.text ?? ''} />
          </div>
        </div>
      )
    case 'text':
    case 'json':
      return (
        <div className={cn(box, card && FADE)}>
          <pre
            className={cn(
              'm-0 whitespace-pre-wrap break-words font-mono text-fg-2 select-text',
              card ? 'p-3 text-[10px] leading-snug' : 'p-4 text-[12px]'
            )}
          >
            {k === 'json' ? prettyJson(content.text ?? '') : content.text}
          </pre>
        </div>
      )
    case 'image':
      return content.url ? (
        <div className={cn(box, 'bg-panel-2')}>
          <img
            src={content.url}
            alt={artifact.name}
            loading="lazy"
            draggable={false}
            className={cn(
              card ? 'h-full w-full object-cover' : 'mx-auto max-h-[70vh] object-contain'
            )}
          />
        </div>
      ) : (
        <Placeholder kind={k} label="No file" className={box} />
      )
    case 'video':
      return content.url ? (
        <div className={cn(box, 'bg-black')}>
          {card ? (
            <>
              {/* #t jumps past black first frames for the thumbnail */}
              <video
                src={`${content.url}#t=0.5`}
                muted
                preload="metadata"
                playsInline
                className="h-full w-full object-cover"
              />
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white">
                  <Play size={14} fill="currentColor" />
                </span>
              </span>
            </>
          ) : (
            <video src={content.url} controls preload="metadata" className="mx-auto max-h-[70vh]" />
          )}
        </div>
      ) : (
        <Placeholder kind={k} label="No file" className={box} />
      )
    case 'audio':
      return content.url ? (
        <div className={cn(box, 'flex items-center justify-center bg-panel-2 p-4')}>
          <audio src={content.url} controls preload="metadata" className="w-full max-w-md" />
        </div>
      ) : (
        <Placeholder kind={k} label="No file" className={box} />
      )
  }
}

function Placeholder({
  kind,
  label,
  className,
  tone = 'muted'
}: {
  kind: ArtifactKind
  label?: string
  className?: string
  tone?: 'muted' | 'error'
}) {
  const Icon = KIND_ICON[kind]
  return (
    <div
      className={cn(
        'flex min-h-24 flex-col items-center justify-center gap-1.5 bg-panel-2 p-3 text-center',
        tone === 'error' ? 'text-err' : 'text-fg-3',
        className
      )}
    >
      <Icon size={22} />
      {label && <span className="max-w-full truncate text-[11px]">{label}</span>}
    </div>
  )
}

function LinkPreview({
  artifact,
  card,
  className
}: {
  artifact: Artifact
  card: boolean
  className?: string
}) {
  return (
    <div className={cn('flex flex-col justify-center gap-1.5 bg-panel-2 p-3', className)}>
      <div className="flex items-center gap-1.5 text-fg-3">
        <Link2 size={14} />
        <span className="truncate text-[11px]">{hostOf(artifact.url)}</span>
      </div>
      <div
        className={cn('break-all text-accent', card ? 'line-clamp-3 text-[11px]' : 'text-[13px]')}
      >
        {artifact.url}
      </div>
      {!card && (
        <button
          className="mt-1 inline-flex w-fit items-center gap-1 text-[12px] text-fg-2 hover:text-fg"
          onClick={() => void api.artifacts.open(artifact.id)}
        >
          <ExternalLink size={12} /> Open link
        </button>
      )}
    </div>
  )
}
