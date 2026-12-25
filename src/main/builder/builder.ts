import type { BuildWorkflowRequest, Workflow } from '@shared/types'
import {
  NotImplementedError,
  type ProviderRegistry,
  type SkillStore,
  type ToolRegistry,
  type WorkflowBuilder
} from '../services'

/**
 * TODO(builder workstream): prompt the chosen provider with the node catalogue,
 * the workflow JSON schema, available tools/skills and the current workflow;
 * get back a WorkflowPatch (src/shared/patch.ts) as JSON; validate with zod and
 * validateWorkflow; lay out new nodes; return the patched workflow + summary.
 */
export class AiWorkflowBuilder implements WorkflowBuilder {
  constructor(
    readonly deps: { providers: ProviderRegistry; tools: ToolRegistry; skills: SkillStore }
  ) {}
  async build(
    _req: BuildWorkflowRequest,
    _base?: Workflow
  ): Promise<{ workflow: Workflow; notes: string }> {
    throw new NotImplementedError('Building workflows with AI')
  }
}
