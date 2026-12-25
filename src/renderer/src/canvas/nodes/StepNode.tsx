import { Handle, Position, type NodeProps } from '@xyflow/react'
import { FileText, Film, Image, Link, Music, Braces, Plus, TriangleAlert } from 'lucide-react'
import { memo, type MouseEvent } from 'react'
import type { ArtifactKind, ArtifactRef } from '@shared/types'
import { cn } from '@/lib/utils'
import { useRunStore } from '@/store/run-store'
import { useCanvasStore } from '../canvas-store'
import { useArtifactUrl, useNodeRun, useToolName } from '../hooks'
import { CANVAS_KIND_META, NODE_WIDTH } from '../kinds'
import { statusLook, TONE_COLOR } from '../status'
import { nodeSummary, previewText } from '../summary'
import type { StepFlowNode } from '../to-flow'
import { KindIcon } from './KindIcon'

const ARTIFACT_ICON: Record<ArtifactKind, typeof FileText> = {
  text: FileText,
  markdown: FileText,
  json: Braces,
  image: Image,
  video: Film,
  audio: Music,
  file: FileText,
  link: Link
}

/** One step card: icon, label, key, summary chips, status and a small output preview. */
function StepNodeInner({ id, data, selected }: NodeProps<StepFlowNode>) {
  const node = data.node
  const meta = CANVAS_KIND_META[node.kind]
  const run = useNodeRun(id)
  const look = statusLook(run?.status)
  const toolName = useToolName()
  const summary = nodeSummary(node, toolName)
  const preview = previewText(run)
  const artifacts = run?.output?.artifacts ?? []
  const hasError = data.issues?.some((i) => i.level === 'error')
  const issueText = data.issues?.map((i) => i.message).join('\n')
  const waiting = run?.status === 'waiting_input'

  const openAdd = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation()
    const pane = (
      e.currentTarget.closest('.react-flow') as HTMLElement | null
    )?.getBoundingClientRect()
    const r = e.currentTarget.getBoundingClientRect()
    useCanvasStore.getState().openAddMenu({
      screen: { x: r.right - (pane?.left ?? 0) + 6, y: r.top - (pane?.top ?? 0) },
      afterId: id
    })
  }

  const openHumanInput = (e: MouseEvent): void => {
    e.stopPropagation()
    useRunStore.getState().openHumanInput(id)
  }

  return (
    <div
      className={cn(
        'fb-step group relative rounded-xl border bg-panel text-fg shadow-sm transition-[border-color,box-shadow]',
        `fb-tone-${look.tone}`,
        selected && 'fb-selected',
        node.disabled && 'opacity-50'
      )}
      style={{ width: node.size?.width ?? NODE_WIDTH, ['--tone' as string]: TONE_COLOR[look.tone] }}
      data-testid={`step-${node.key}`}
    >
      {meta.input && <Handle type="target" position={Position.Left} className="fb-handle" />}

      <div className="flex items-start gap-2 px-3 pt-2.5">
        <KindIcon kind={node.kind} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-semibold leading-[18px]">{node.label}</div>
          <div className="truncate font-mono text-[10.5px] leading-4 text-fg-3">{node.key}</div>
        </div>
        {(hasError || (data.issues?.length ?? 0) > 0) && (
          <span title={issueText} className={hasError ? 'text-err' : 'text-warn'}>
            <TriangleAlert size={13} />
          </span>
        )}
        {run && run.status !== 'idle' && (
          <span
            className={cn(
              'fb-pill shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium',
              look.tone === 'running' && 'fb-shimmer'
            )}
          >
            {look.label}
          </span>
        )}
      </div>

      <div className="flex min-h-[22px] flex-wrap items-center gap-1 px-3 pb-2.5 pt-1.5">
        {summary.chips.map((c, i) => (
          <span
            key={`${c}-${i}`}
            className="max-w-[160px] truncate rounded bg-panel-2 px-1.5 py-px text-[10.5px] text-fg-2"
          >
            {c}
          </span>
        ))}
        {summary.line && <span className="truncate text-[11px] text-fg-3">{summary.line}</span>}
      </div>

      {waiting && (
        <button
          className="nodrag mx-3 mb-2.5 w-[calc(100%-24px)] rounded-md bg-warn/15 px-2 py-1 text-left text-[11px] font-medium text-warn hover:bg-warn/25"
          onClick={openHumanInput}
        >
          Your turn: open the form
        </button>
      )}

      {(preview || artifacts.length > 0) && (
        <div className="border-t border-border px-3 py-2">
          {preview && (
            <div
              className={cn(
                'line-clamp-3 whitespace-pre-wrap text-[11px] leading-4',
                run?.status === 'failed' ? 'text-err' : 'text-fg-2'
              )}
            >
              {preview.lines.join('\n')}
              {preview.live && <span className="fb-caret" />}
            </div>
          )}
          {artifacts.length > 0 && <ArtifactStrip artifacts={artifacts} />}
        </div>
      )}

      {meta.output && (
        <>
          <Handle type="source" position={Position.Right} className="fb-handle" />
          <button
            className="fb-add nodrag nopan absolute -right-8 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full border border-border bg-panel text-fg-2 opacity-0 shadow-sm transition-opacity hover:border-accent hover:text-accent group-hover:opacity-100"
            title="Add the next step"
            aria-label="Add the next step"
            onClick={openAdd}
          >
            <Plus size={12} />
          </button>
        </>
      )}
    </div>
  )
}

function ArtifactStrip({ artifacts }: { artifacts: ArtifactRef[] }) {
  const images = artifacts.filter((a) => a.kind === 'image').slice(0, 3)
  const others = artifacts.filter((a) => a.kind !== 'image')
  return (
    <div className="mt-1.5 space-y-1.5">
      {images.length > 0 && (
        <div className="flex gap-1">
          {images.map((a) => (
            <Thumb key={a.id} artifact={a} />
          ))}
          {artifacts.filter((a) => a.kind === 'image').length > images.length && (
            <span className="grid h-12 w-10 place-items-center rounded bg-panel-2 text-[10px] text-fg-3">
              +{artifacts.filter((a) => a.kind === 'image').length - images.length}
            </span>
          )}
        </div>
      )}
      {others.slice(0, 3).map((a) => {
        const Icon = ARTIFACT_ICON[a.kind]
        return (
          <div key={a.id} className="flex items-center gap-1 text-[10.5px] text-fg-2">
            <Icon size={11} className="shrink-0 text-fg-3" />
            <span className="truncate">{a.name}</span>
          </div>
        )
      })}
      {others.length > 3 && <div className="text-[10px] text-fg-3">+{others.length - 3} more</div>}
    </div>
  )
}

function Thumb({ artifact }: { artifact: ArtifactRef }) {
  const url = useArtifactUrl(artifact.id)
  return url ? (
    <img
      src={url}
      alt={artifact.name}
      className="h-12 w-16 rounded object-cover"
      draggable={false}
    />
  ) : (
    <span className="grid h-12 w-16 place-items-center rounded bg-panel-2 text-fg-3">
      <Image size={14} />
    </span>
  )
}

export const StepNode = memo(StepNodeInner)
