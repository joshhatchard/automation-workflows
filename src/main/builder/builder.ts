import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkflow } from '@shared/factory'
import type {
  AiEvent,
  BuildWorkflowRequest,
  BuildWorkflowResult,
  ModelRef,
  Workflow
} from '@shared/types'
import type { ProviderRegistry, SkillStore, ToolRegistry, WorkflowBuilder } from '../services'
import { draftToPatch, type ConvertResult } from './convert'
import { DRAFT_JSON_SCHEMA, extractJson, parseDraft, type DraftPatch } from './draft'
import { dryRunDraft } from './dry-run'
import { builderSystemPrompt, builderUserPrompt, retryPrompt } from './prompt'
import { parseRequest } from './requests'

export interface AiWorkflowBuilderDeps {
  providers: ProviderRegistry
  tools: ToolRegistry
  skills: SkillStore
  /** How long one AI answer may take. Default 5 minutes. */
  timeoutMs?: number
}

/** A build result plus the same change as ops (for tests, logs and a later "explain" view). */
export interface BuildResult extends BuildWorkflowResult {
  patch: ConvertResult['patch']
}

type AskResult = { ok: true; draft: DraftPatch } | { ok: false; error: string; raw: string }

/**
 * "Build with AI": asks the chosen provider for a change to the workflow,
 * validates it, lays out new steps and returns the changed workflow. Nothing
 * is saved here; the renderer shows a preview and the user applies or discards.
 */
export class AiWorkflowBuilder implements WorkflowBuilder {
  constructor(readonly deps: AiWorkflowBuilderDeps) {}

  async build(req: BuildWorkflowRequest, base?: Workflow): Promise<BuildResult> {
    if (!req.prompt.trim()) throw new Error('Describe the workflow or the change you want.')
    const start = base ?? createWorkflow()

    const [allTools, allSkills, settings] = await Promise.all([
      this.deps.tools.list().catch(() => []),
      this.deps.skills.list().catch(() => []),
      this.deps.providers.settings.get()
    ])
    const tools = req.availableToolIds
      ? allTools.filter((t) => req.availableToolIds!.includes(t.id))
      : allTools
    const skills = req.availableSkillIds
      ? allSkills.filter((s) => req.availableSkillIds!.includes(s.id))
      : allSkills
    const defaultModel: ModelRef =
      req.provider === 'mock'
        ? { provider: 'mock' }
        : {
            provider: settings.defaultProvider,
            ...(settings.defaultModel ? { model: settings.defaultModel } : {})
          }
    const ctx = { tools, skills, defaultModel }

    if (req.provider === 'mock') {
      return this.finish(draftToPatch(start, dryRunDraft(req.prompt, start, tools), ctx))
    }

    const system = builderSystemPrompt({ tools, skills })
    const userPrompt = builderUserPrompt(req.prompt, start)

    // "Explain" never changes the workflow, whatever the AI sends back.
    const explainOnly = parseRequest(req.prompt).kind === 'explain'

    const attempt = async (prompt: string) => {
      const asked = await this.ask(req, system, prompt)
      const answer: typeof asked =
        explainOnly && asked.ok ? { ok: true, draft: { ...asked.draft, ops: [] } } : asked
      const result = answer.ok ? draftToPatch(start, answer.draft, ctx) : null
      const errors = answer.ok ? result!.errors : [answer.error]
      return { answer, result, errors }
    }

    const first = await attempt(userPrompt)
    if (first.errors.length === 0) return this.finish(first.result!)

    // One retry with the problems spelled out.
    const previous = first.answer.ok ? JSON.stringify(first.answer.draft) : first.answer.raw
    const second = await attempt(
      `${userPrompt}\n\nYour previous answer:\n${previous}\n\n${retryPrompt(first.errors)}`
    )
    if (second.errors.length === 0) return this.finish(second.result!)

    throw new Error(
      `The AI's change didn't fit the workflow, even on a second try. ${second.errors
        .slice(0, 3)
        .join(' ')}`
    )
  }

  private finish(result: ConvertResult): BuildResult {
    const summary = result.patch.summary || 'Updated the workflow.'
    return {
      workflow: result.workflow,
      notes: [summary, ...result.notes].join('\n'),
      patch: result.patch,
      ...(result.newSkills.length ? { newSkills: result.newSkills } : {}),
      ...(result.newTools.length ? { newTools: result.newTools } : {})
    }
  }

  /** One provider call. Returns the parsed draft, or a readable problem to retry with. */
  private async ask(req: BuildWorkflowRequest, system: string, prompt: string): Promise<AskResult> {
    const provider = this.deps.providers.get(req.provider)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.deps.timeoutMs ?? 5 * 60_000)
    // CLI providers need a working folder: a throwaway one, never the user's repo.
    const cwd = await mkdtemp(join(tmpdir(), 'flowboard-builder-'))
    let done: Extract<AiEvent, { type: 'done' }> | undefined
    let streamed = ''
    try {
      for await (const e of provider.run(
        {
          system,
          prompt,
          ...(req.model ? { model: req.model } : {}),
          outputFormat: 'json',
          jsonSchema: DRAFT_JSON_SCHEMA,
          cwd
        },
        { signal: controller.signal }
      )) {
        if (controller.signal.aborted) break
        if (e.type === 'text') streamed += e.delta
        else if (e.type === 'error') throw new Error(e.message)
        else if (e.type === 'done') done = e
      }
    } catch (e) {
      if (controller.signal.aborted)
        throw new Error('The AI took too long to answer. Try again.', { cause: e })
      throw e instanceof Error ? e : new Error(String(e), { cause: e })
    } finally {
      clearTimeout(timer)
      await rm(cwd, { recursive: true, force: true }).catch(() => {})
    }
    if (controller.signal.aborted) throw new Error('The AI took too long to answer. Try again.')
    if (!done) throw new Error('The AI stopped before it finished.')

    const raw = done.text || streamed
    let json: unknown = done.json
    if (json === undefined) {
      try {
        json = extractJson(raw)
      } catch (e) {
        return { ok: false, error: (e as Error).message, raw }
      }
    }
    const parsed = parseDraft(json)
    if (!parsed.ok)
      return { ok: false, error: `The answer wasn't in the expected shape: ${parsed.error}`, raw }
    return { ok: true, draft: parsed.draft }
  }
}
