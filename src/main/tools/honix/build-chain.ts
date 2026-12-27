import type { Run, RunEvent, Workflow } from '@shared/types'
import type { DagRunEngine } from '../../engine'
import type { WorkflowStore } from '../../services'
import {
  failHonixScript,
  loadHonixScripts,
  recoverHonixScripts,
  releaseHonixScript,
  resumeHonixScript
} from './bank'

const NEXT_SCRIPT_TOOL = 'honix_next_script'

function isHonixBuild(run: Run): boolean {
  return (
    !run.dryRun &&
    !run.testNodeId &&
    run.workflow.nodes.some(
      (node) => node.kind === 'tool' && node.config.toolId === NEXT_SCRIPT_TOOL
    )
  )
}

/**
 * Keeps the Honix reel queue moving after a normal build finishes.  It is deliberately
 * separate from the tool: the tool owns one script and this listens for the run that owns it.
 */
export class HonixBuildChain {
  private queue = Promise.resolve()
  private disposed = false
  private readonly unsubscribe: () => void

  constructor(
    private readonly deps: { dataDir: string; workflows: WorkflowStore; engine: DagRunEngine }
  ) {
    this.unsubscribe = deps.engine.onEvent((event) => this.onEvent(event))
  }

  /** Mark scripts interrupted by the last app session as retryable. This never starts a run. */
  async recover(): Promise<void> {
    try {
      await recoverHonixScripts(this.deps.dataDir)
    } catch (error) {
      console.error('[honix build chain] recovery failed', error)
    }
  }

  dispose(): void {
    this.disposed = true
    this.unsubscribe()
  }

  private onEvent(event: RunEvent): void {
    if (this.disposed || event.type !== 'run.status') return
    this.queue = this.queue
      .then(() => this.handle(event))
      .catch((error) => console.error('[honix build chain] failed', error))
  }

  private async handle(event: Extract<RunEvent, { type: 'run.status' }>): Promise<void> {
    if (this.disposed) return
    const run = await this.deps.engine.get(event.runId)
    if (!run || !isHonixBuild(run)) return

    if (event.status === 'running') {
      // On an initial start this is a no-op. On "Run again from here" it restores the claim.
      await resumeHonixScript(this.deps.dataDir, run.id)
      return
    }
    if (event.status === 'cancelled') {
      await releaseHonixScript(this.deps.dataDir, run.id)
      return
    }
    if (event.status === 'failed') {
      // A failure before the claiming step must not keep launching empty runs.
      const claimed = await failHonixScript(this.deps.dataDir, run.id, run.error ?? 'Build failed.')
      if (claimed) await this.startNext(run)
      return
    }
    if (event.status !== 'succeeded') return

    const claimed = (await loadHonixScripts(this.deps.dataDir)).some(
      (script) => script.runId === run.id
    )
    if (claimed) await this.startNext(run)
  }

  private async startNext(run: Run): Promise<void> {
    if (this.disposed) return
    const scripts = await loadHonixScripts(this.deps.dataDir)
    if (!scripts.some((script) => script.status === 'approved')) return
    if (scripts.some((script) => script.status === 'building')) return

    const current = await this.deps.workflows.get(run.workflowId)
    const workflow: Workflow = current ?? run.workflow
    if (this.disposed) return
    await this.deps.engine.start(workflow, {
      ...(run.triggerInputs ? { triggerInputs: run.triggerInputs } : {}),
      trigger: run.trigger
    })
  }
}
