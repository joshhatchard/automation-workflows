import type { NodeId, Run, RunEvent, RunId, StartRunOptions, Workflow } from '@shared/types'
import { NotImplementedError, type RunEngine, type RunEngineDeps } from '../services'

/**
 * TODO(engine workstream): DAG runner.
 *  - snapshot workflow, topoSort (reject cycles), ready-set scheduler (concurrency 3)
 *  - per node: build TemplateContext from finished steps, renderTemplate/renderParams
 *  - agent -> providers.get(model.provider).run(), inline skills into system, stream node.text
 *  - tool -> tools.execute(); human -> waiting_input + humanRequest, resume on submitHumanInput
 *  - output -> artifacts.save(); agent/tool saveAs -> artifacts.save()
 *  - per-run work dir <workRoot>/<runId>/<nodeKey>/ ; new files there become artifacts
 *  - cancel via AbortController; persist with runs.save(); emit RunEvents
 */
export class DagRunEngine implements RunEngine {
  private readonly listeners = new Set<(e: RunEvent) => void>()
  constructor(readonly deps: RunEngineDeps) {}

  async start(_workflow: Workflow, _opts?: StartRunOptions): Promise<RunId> {
    throw new NotImplementedError('Running workflows')
  }
  async cancel(_runId: RunId): Promise<void> {}
  async submitHumanInput(
    _runId: RunId,
    _nodeId: NodeId,
    _values: Record<string, unknown>
  ): Promise<void> {
    throw new NotImplementedError('Human steps')
  }
  async retryNode(_runId: RunId, _nodeId: NodeId): Promise<void> {
    throw new NotImplementedError('Retrying a step')
  }
  async get(runId: RunId): Promise<Run | null> {
    return this.deps.runs.get(runId)
  }
  onEvent(listener: (e: RunEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  protected emit(e: RunEvent): void {
    for (const l of this.listeners) l(e)
  }
  async recover(): Promise<void> {}
  async dispose(): Promise<void> {}
}
