import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkflow } from '@shared/factory'
import type { Run, RunStatus } from '@shared/types'

/** A fresh temp folder per test; call the returned cleanup in afterEach. */
export async function tempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'flowboard-storage-'))
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

export function makeRun(over: Partial<Run> & { status?: RunStatus } = {}): Run {
  const workflow = createWorkflow()
  return {
    id: over.id ?? globalThis.crypto.randomUUID(),
    workflowId: over.workflowId ?? workflow.id,
    workflow,
    status: 'running',
    startedAt: new Date().toISOString(),
    nodes: {},
    trigger: 'manual',
    ...over
  }
}
