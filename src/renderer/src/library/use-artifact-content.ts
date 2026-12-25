import { useEffect, useState } from 'react'
import type { Artifact } from '@shared/types'
import { api } from '@/lib/api'

export interface ArtifactContent {
  text?: string
  url?: string
}

type State =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; content: ArtifactContent }
  | { status: 'error'; message: string }

const MAX_CACHED = 200
const cache = new Map<string, Promise<ArtifactContent>>()

/** One read per artifact, shared by every preview that shows it. */
export function readArtifact(id: string): Promise<ArtifactContent> {
  let p = cache.get(id)
  if (!p) {
    p = api.artifacts.read(id)
    p.catch(() => cache.delete(id))
    cache.set(id, p)
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
  }
  return p
}

/** Forget a cached read (after a delete). */
export function forgetArtifact(id: string): void {
  cache.delete(id)
}

/**
 * Load an artifact's text or file URL. Pass `enabled: false` to skip loading
 * (for example when a card can show the stored preview instead).
 */
export function useArtifactContent(artifact: Artifact, enabled = true): State {
  const [state, setState] = useState<State>({ status: 'idle' })
  useEffect(() => {
    if (!enabled) return
    let live = true
    setState({ status: 'loading' })
    readArtifact(artifact.id).then(
      (content) => live && setState({ status: 'ready', content }),
      (e: unknown) =>
        live && setState({ status: 'error', message: (e as Error)?.message ?? 'Could not open' })
    )
    return () => {
      live = false
    }
  }, [artifact.id, enabled])
  return state
}
