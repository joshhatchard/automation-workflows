import { useEffect, useState } from 'react'
import type { ArtifactId, NodeId, NodeRunState, NodeRunStatus, ToolDefinition } from '@shared/types'
import { api } from '@/lib/api'
import { useRunStore } from '@/store/run-store'
import { useWorkflowStore } from '@/store/workflow-store'

/** The active run's state for one node, if the active run belongs to the open workflow. */
export function useNodeRun(nodeId: NodeId): NodeRunState | undefined {
  const workflowId = useWorkflowStore((s) => s.workflow?.id)
  return useRunStore((s) => {
    const run = s.activeRunId ? s.runs[s.activeRunId] : undefined
    if (!run || run.workflowId !== workflowId) return undefined
    return run.nodes[nodeId]
  })
}

/**
 * Status of every node in the active run, as one stable string so callers
 * only re-render when a status changes (not on every streamed token).
 */
export function useRunStatusKey(): string {
  const workflowId = useWorkflowStore((s) => s.workflow?.id)
  return useRunStore((s) => {
    const run = s.activeRunId ? s.runs[s.activeRunId] : undefined
    if (!run || run.workflowId !== workflowId) return ''
    return Object.values(run.nodes)
      .map((n) => `${n.nodeId}:${n.status}`)
      .join('|')
  })
}

export function parseStatusKey(key: string): Record<NodeId, NodeRunStatus> {
  const out: Record<NodeId, NodeRunStatus> = {}
  if (!key) return out
  for (const part of key.split('|')) {
    const i = part.lastIndexOf(':')
    out[part.slice(0, i)] = part.slice(i + 1) as NodeRunStatus
  }
  return out
}

let toolsPromise: Promise<ToolDefinition[]> | null = null
let toolsCache: ToolDefinition[] | null = null

/** Tool names for chips. Loaded once; falls back to the raw id. */
export function useToolName(): (id: string) => string {
  const [tools, setTools] = useState<ToolDefinition[] | null>(toolsCache)
  useEffect(() => {
    if (toolsCache) return
    toolsPromise ??= api.tools.list().catch(() => [])
    let alive = true
    void toolsPromise.then((t) => {
      toolsCache = t
      if (alive) setTools(t)
    })
    return () => {
      alive = false
    }
  }, [])
  return (id) => tools?.find((t) => t.id === id)?.name ?? id
}

const urlCache = new Map<ArtifactId, string | null>()

/** file:// (or data) URL for a media artifact, for thumbnails. */
export function useArtifactUrl(id: ArtifactId | undefined): string | null {
  const [url, setUrl] = useState<string | null>(id ? (urlCache.get(id) ?? null) : null)
  useEffect(() => {
    if (!id || urlCache.has(id)) return
    let alive = true
    api.artifacts
      .read(id)
      .then((r) => {
        urlCache.set(id, r.url ?? null)
        if (alive) setUrl(r.url ?? null)
      })
      .catch(() => urlCache.set(id, null))
    return () => {
      alive = false
    }
  }, [id])
  return id ? (url ?? urlCache.get(id) ?? null) : null
}
