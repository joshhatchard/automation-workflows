import { ExternalLink, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Artifact, ArtifactRef, NodeId, RunId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { ArtifactPreview } from '@/library'
import { Chip } from '../ui'

/**
 * Files a step produced in a run. A run's result only names its files, so the
 * full records are loaded from the Library and previewed with ArtifactPreview.
 */
export function ArtifactList({
  artifacts,
  runId,
  nodeId
}: {
  artifacts: ArtifactRef[]
  runId: RunId
  nodeId: NodeId
}) {
  const [full, setFull] = useState<Record<string, Artifact>>({})
  const ids = artifacts.map((a) => a.id).join(',')

  useEffect(() => {
    if (!ids) return
    let alive = true
    api.artifacts
      .list({ runId, nodeId })
      .then((list) => alive && setFull(Object.fromEntries(list.map((a) => [a.id, a]))))
      .catch(() => alive && setFull({}))
    return () => {
      alive = false
    }
  }, [runId, nodeId, ids])

  if (artifacts.length === 0) return null
  return (
    <ul className="space-y-1.5">
      {artifacts.map((a) => (
        <ArtifactRow key={a.id} artifact={a} full={full[a.id]} />
      ))}
    </ul>
  )
}

function ArtifactRow({ artifact, full }: { artifact: ArtifactRef; full?: Artifact }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="rounded-md border border-border">
      <div className="flex items-center gap-1.5 px-2 py-1">
        <button
          className="min-w-0 flex-1 truncate text-left text-xs text-fg disabled:cursor-default"
          disabled={!full}
          title={full ? 'Show a preview' : undefined}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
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
      {open && full && (
        <div className="max-h-96 overflow-auto border-t border-border">
          <ArtifactPreview artifact={full} variant="full" />
        </div>
      )}
    </li>
  )
}
