import { create } from 'zustand'
import type {
  CustomToolSpec,
  NodeId,
  ProviderId,
  ProviderStatus,
  Skill,
  Workflow,
  WorkflowId
} from '@shared/types'
import { api } from '@/lib/api'
import { useWorkflowStore } from '@/store/workflow-store'
import { changedSince, diffWorkflows, type WorkflowDiff } from './diff'
import { useRunStore } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { EXPLAIN_PROMPT, fixPrompt, focusPrompt } from './focus'

export interface ChatMessage {
  id: string
  role: 'user' | 'ai' | 'system'
  text: string
  /** For user messages about one step: that step's name. */
  about?: string
}

/** An AI change waiting for Apply or Discard. */
export interface Proposal {
  workflowId: WorkflowId
  /** The workflow as it was when we asked. */
  base: Workflow
  /** The workflow with the AI's change in it. */
  workflow: Workflow
  notes: string
  diff: WorkflowDiff
  /** Everything asked so far for this proposal (follow-ups refine it). */
  prompt: string
  /** New skills and custom tools the change uses; saved on Apply, before the workflow. */
  newSkills?: Skill[]
  newTools?: CustomToolSpec[]
}

interface BuilderState {
  messages: ChatMessage[]
  provider: ProviderId
  model: string
  providers: ProviderStatus[]
  busy: boolean
  proposal: Proposal | null
  /** The chat belongs to this workflow; switching workflows clears it. */
  workflowId: WorkflowId | null
  /** The user closed the "this step" chip for this step; chat is about the whole workflow again. */
  dismissedFocusId: NodeId | null
  loadProviders(): Promise<void>
  setProvider(id: ProviderId): void
  setModel(model: string): void
  /** Send a message. With `focusNodeId`, the request is about that one step. */
  send(text: string, focusNodeId?: NodeId | null, opts?: SendOptions): Promise<void>
  /** Ask for a plain-words walk through the open workflow. Changes nothing. */
  explain(): Promise<void>
  /** Open the chat and ask for a fix for a failed step in the shown run. */
  fixStep(nodeId: NodeId): Promise<void>
  dismissFocus(id: NodeId | null): void
  /** Save any new skills and tools, then put the change on the canvas. */
  apply(): Promise<void>
  discard(): void
  reset(workflowId: WorkflowId | null): void
}

interface SendOptions {
  /** The full request for the AI when it differs from what the chat shows. */
  prompt?: string
  /** explain: never a proposal. fix: no "nothing changed" remark (the answer says what to do). */
  kind?: 'build' | 'explain' | 'fix'
}

let seq = 0
const msg = (role: ChatMessage['role'], text: string): ChatMessage => ({
  id: `m${++seq}`,
  role,
  text
})

export const useBuilderStore = create<BuilderState>((set, get) => ({
  messages: [],
  provider: 'claude-code',
  model: '',
  providers: [],
  busy: false,
  proposal: null,
  workflowId: null,
  dismissedFocusId: null,

  async loadProviders() {
    const [providers, settings] = await Promise.all([
      api.ai.providers().catch(() => [] as ProviderStatus[]),
      api.ai.getSettings().catch(() => null)
    ])
    const preferred = settings?.defaultProvider ?? get().provider
    const usable = providers.find((p) => p.id === preferred && p.available)
      ? preferred
      : (providers.find((p) => p.available && p.id !== 'mock')?.id ?? preferred)
    set({ providers, provider: usable, model: get().model || (settings?.defaultModel ?? '') })
  },

  setProvider(provider) {
    set({ provider })
  },

  setModel(model) {
    set({ model })
  },

  dismissFocus(id) {
    set({ dismissedFocusId: id })
  },

  async send(raw, focusNodeId, opts = {}) {
    const kind = opts.kind ?? 'build'
    const text = raw.trim()
    if (!text || get().busy) return
    const wfStore = useWorkflowStore.getState()
    const focus = focusNodeId
      ? wfStore.workflow?.nodes.find((n) => n.id === focusNodeId)
      : undefined
    const userMsg = { ...msg('user', text), ...(focus ? { about: focus.label } : {}) }

    set((s) => ({ messages: [...s.messages, userMsg], busy: true }))
    try {
      // "New workflow from a prompt": start from a blank one.
      if (!wfStore.workflow) await wfStore.create()
      await useWorkflowStore.getState().save() // main reads the saved copy
      const base = useWorkflowStore.getState().workflow
      if (!base) throw new Error('Couldn’t open a workflow to build in.')
      if (get().workflowId !== base.id) set({ workflowId: base.id })

      // A follow-up while a change is waiting refines that change (explain and fix stand alone).
      const asked = opts.prompt ?? (focus ? focusPrompt(focus, text) : text)
      const pending = get().proposal
      const prompt =
        kind === 'build' &&
        pending &&
        pending.workflowId === base.id &&
        !changedSince(pending.base, base)
          ? `${pending.prompt}\n\nThen also: ${asked}`
          : asked

      const { provider, model } = get()
      const res = await api.ai.buildWorkflow({
        prompt,
        provider,
        ...(model.trim() ? { model: model.trim() } : {}),
        baseWorkflowId: base.id
      })
      const diff = diffWorkflows(base, res.workflow)
      const reply = res.notes.trim() || 'Here’s a change.'
      const newSkills = res.newSkills ?? []
      const newTools = res.newTools ?? []
      const nothingNew = diff.empty && newSkills.length === 0 && newTools.length === 0
      if (kind === 'explain' || nothingNew) {
        const note = kind === 'build' ? '\n\nThat doesn’t change anything, though.' : ''
        // an explanation leaves any waiting change where it was
        set((s) => ({
          proposal: kind === 'explain' ? s.proposal : null,
          messages: [...s.messages, msg('ai', `${reply}${note}`)]
        }))
        return
      }
      set((s) => ({
        proposal: {
          workflowId: base.id,
          base,
          workflow: res.workflow,
          notes: reply,
          diff,
          prompt,
          newSkills,
          newTools
        },
        messages: [...s.messages, msg('ai', reply)]
      }))
    } catch (e) {
      set((s) => ({ messages: [...s.messages, msg('system', errorText(e))] }))
    } finally {
      set({ busy: false })
    }
  },

  async explain() {
    await get().send('Explain this workflow', null, { kind: 'explain', prompt: EXPLAIN_PROMPT })
  },

  async fixStep(nodeId) {
    const wf = useWorkflowStore.getState().workflow
    const node = wf?.nodes.find((n) => n.id === nodeId)
    const runs = useRunStore.getState()
    const run = runs.activeRunId ? runs.runs[runs.activeRunId] : undefined
    const state = run?.workflowId === wf?.id ? run?.nodes[nodeId] : undefined
    if (!node || !state) return
    useUiStore.getState().setRightPanel('builder')
    await get().send(`Fix “${node.label}”`, nodeId, {
      kind: 'fix',
      prompt: fixPrompt(node, state.error ?? run?.error ?? '', state.logs)
    })
  },

  async apply() {
    const p = get().proposal
    if (!p || get().busy) return
    const wfStore = useWorkflowStore.getState()
    const current = wfStore.workflow
    if (!current || current.id !== p.workflowId) {
      set((s) => ({
        proposal: null,
        messages: [...s.messages, msg('system', 'That change was for another workflow.')]
      }))
      return
    }
    if (changedSince(p.base, current)) {
      set((s) => ({
        messages: [
          ...s.messages,
          msg(
            'system',
            'The workflow changed since I drafted this, so I didn’t apply it. Ask again and I’ll redo it on the latest version.'
          )
        ]
      }))
      return
    }
    const newSkills = p.newSkills ?? []
    const newTools = p.newTools ?? []
    if (newSkills.length || newTools.length) {
      set({ busy: true })
      try {
        for (const skill of newSkills) await api.skills.save(skill)
        for (const tool of newTools) await api.tools.saveCustom(tool)
      } catch (e) {
        set((s) => ({
          busy: false,
          messages: [
            ...s.messages,
            msg(
              'system',
              `Couldn’t save the new skill or tool, so nothing changed: ${errorText(e)}`
            )
          ]
        }))
        return
      }
      set({ busy: false })
      // the workflow may have been edited while saving
      if (changedSince(p.base, useWorkflowStore.getState().workflow ?? p.base)) {
        set((s) => ({
          messages: [
            ...s.messages,
            msg(
              'system',
              'I saved the new skill or tool, but the workflow changed meanwhile, so I didn’t apply the rest. Ask again to redo it.'
            )
          ]
        }))
        return
      }
    }
    wfStore.update(
      (wf) => ({
        ...p.workflow,
        createdAt: wf.createdAt,
        updatedAt: wf.updatedAt,
        viewport: wf.viewport
      }),
      { by: 'ai' }
    )
    if (p.diff.added.length) wfStore.select(p.diff.added)
    const saved = [
      ...newSkills.map((k) => `the skill “${k.name}”`),
      ...newTools.map((t) => `the tool “${t.name}”`)
    ]
    const text = saved.length ? `Applied, and saved ${saved.join(' and ')}.` : 'Applied.'
    set((s) => ({ proposal: null, messages: [...s.messages, msg('system', text)] }))
  },

  discard() {
    if (!get().proposal) return
    set((s) => ({ proposal: null, messages: [...s.messages, msg('system', 'Discarded.')] }))
  },

  reset(workflowId) {
    set({ messages: [], proposal: null, workflowId, dismissedFocusId: null })
  }
}))

function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  // Electron wraps main-process errors: "Error invoking remote method 'ai:buildWorkflow': Error: ..."
  return raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
}

/** Failed steps in the run shown for the open workflow (for "Fix with AI"). */
export function useFailedSteps(): { id: NodeId; label: string; error?: string }[] {
  const wf = useWorkflowStore((s) => s.workflow)
  const run = useRunStore((s) => (s.activeRunId ? s.runs[s.activeRunId] : undefined))
  if (!wf || !run || run.workflowId !== wf.id) return []
  return Object.values(run.nodes)
    .filter((n) => n.status === 'failed')
    .map((n) => ({ id: n.nodeId, error: n.error, node: wf.nodes.find((w) => w.id === n.nodeId) }))
    .filter((n) => !!n.node)
    .map((n) => ({ id: n.id, label: n.node!.label, error: n.error }))
}

/** Open the chat and ask for a fix (for the inspector, run panel or canvas to call). */
export function fixWithAi(nodeId: NodeId): Promise<void> {
  return useBuilderStore.getState().fixStep(nodeId)
}

/**
 * For the canvas: the change waiting for Apply, if it's for the open workflow.
 * Render `proposal.workflow` and highlight `diff.added` / `diff.changed`, and
 * show `diff.removed` faded, while this is non-null.
 */
export function useBuilderPreview(): Proposal | null {
  const proposal = useBuilderStore((s) => s.proposal)
  const openId = useWorkflowStore((s) => s.workflow?.id)
  return proposal && proposal.workflowId === openId ? proposal : null
}
