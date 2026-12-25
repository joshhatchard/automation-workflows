import type { ArtifactId, IsoDate, NodeId, RunId, WorkflowId } from './ids'

export type ArtifactKind =
  'text' | 'markdown' | 'json' | 'image' | 'video' | 'audio' | 'file' | 'link'

/**
 * Anything a run produces that the user may want to keep: a script, a list of
 * hooks, extracted frames, a voiceover. Files live on disk under the app's data
 * folder; this record is the index entry.
 */
export interface Artifact {
  id: ArtifactId
  workflowId: WorkflowId
  runId: RunId
  nodeId: NodeId
  name: string
  kind: ArtifactKind
  mimeType: string
  /** Path relative to the artifacts root. Absent for 'link'. */
  relPath?: string
  /** For 'link' artifacts. */
  url?: string
  sizeBytes?: number
  /** Short text preview (first ~500 chars) for lists. */
  preview?: string
  createdAt: IsoDate
  /** Pinned artifacts are kept when old runs are cleaned up. */
  pinned?: boolean
}

export interface ArtifactRef {
  id: ArtifactId
  name: string
  kind: ArtifactKind
}

export interface ArtifactQuery {
  workflowId?: WorkflowId
  runId?: RunId
  nodeId?: NodeId
  kind?: ArtifactKind
}

/** Input for creating an artifact from main-process code (engine, tools). */
export type NewArtifact =
  | { name: string; kind: ArtifactKind; mimeType?: string; content: string | Uint8Array }
  | { name: string; kind: ArtifactKind; mimeType?: string; sourcePath: string; move?: boolean }
  | { name: string; kind: 'link'; url: string }
