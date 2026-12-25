import type { AiSettings, ModelRef, Workflow } from './types'

/**
 * The model an agent step really runs on. A step whose ModelRef has
 * `inherit: true` uses the workflow's default model, else the app's default
 * provider and model from settings. Engine, inspector and builder share this.
 */
export function resolveModelRef(
  step: ModelRef,
  workflow: Pick<Workflow, 'defaultModel'> | undefined,
  settings: Pick<AiSettings, 'defaultProvider' | 'defaultModel'>
): { provider: ModelRef['provider']; model?: string } {
  if (!step.inherit) return { provider: step.provider, model: step.model || undefined }
  const wf = workflow?.defaultModel
  if (wf && !wf.inherit) return { provider: wf.provider, model: wf.model || undefined }
  return { provider: settings.defaultProvider, model: settings.defaultModel || undefined }
}
