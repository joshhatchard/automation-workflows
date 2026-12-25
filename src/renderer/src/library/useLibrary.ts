import { useCallback, useEffect, useRef, useState } from 'react'
import type { Artifact, Run, Workflow } from '@shared/types'
import { api } from '@/lib/api'
import { forgetArtifact } from './use-artifact-content'

/** Every artifact, kept fresh as runs save new outputs. */
export function useLibraryArtifacts(): {
  artifacts: Artifact[]
  loading: boolean
  error: string | null
  reload(): Promise<void>
  setPinned(id: string, pinned: boolean): Promise<void>
  remove(id: string): Promise<void>
} {
  const [artifacts, setArtifacts] = useState<Artifact[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setArtifacts(await api.artifacts.list({}))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = api.runs.onEvent((e) => {
      if (e.type === 'artifact.created' || (e.type === 'run.status' && e.status !== 'running')) {
        clearTimeout(timer)
        timer = setTimeout(() => void reload(), 300)
      }
    })
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [reload])

  const setPinned = useCallback(
    async (id: string, pinned: boolean) => {
      setArtifacts((list) => list.map((a) => (a.id === id ? { ...a, pinned } : a)))
      try {
        await api.artifacts.pin(id, pinned)
      } catch (e) {
        setError((e as Error).message)
        void reload()
      }
    },
    [reload]
  )

  const remove = useCallback(
    async (id: string) => {
      setArtifacts((list) => list.filter((a) => a.id !== id))
      forgetArtifact(id)
      try {
        await api.artifacts.delete(id)
      } catch (e) {
        setError((e as Error).message)
        void reload()
      }
    },
    [reload]
  )

  return { artifacts, loading, error, reload, setPinned, remove }
}

/**
 * Loads things by id once and keeps them (current workflows for step labels,
 * frozen runs for the detail panel). Missing ones are remembered as null.
 */
export function useLoader<T>(
  load: (id: string) => Promise<T | null>,
  ids: string[]
): Record<string, T | null> {
  const [byId, setById] = useState<Record<string, T | null>>({})
  const asked = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const key = [...new Set(ids)].sort().join('|')
  useEffect(() => {
    for (const id of key ? key.split('|') : []) {
      if (asked.current.has(id)) continue
      asked.current.add(id)
      load(id).then(
        (v) => mounted.current && setById((m) => ({ ...m, [id]: v })),
        () => mounted.current && setById((m) => ({ ...m, [id]: null }))
      )
    }
  }, [key, load])
  return byId
}

export const loadWorkflow = (id: string): Promise<Workflow | null> => api.workflows.get(id)
export const loadRun = (id: string): Promise<Run | null> => api.runs.get(id)
