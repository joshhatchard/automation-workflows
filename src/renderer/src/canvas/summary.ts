import { describeCron } from '@shared/cron'
import type { NodeRunState, ProviderId, WorkflowNode } from '@shared/types'

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  anthropic: 'Claude API',
  mock: 'Mock'
}

export interface NodeSummary {
  /** Small chips under the title (model, tools, counts). */
  chips: string[]
  /** One muted line when there are no chips. */
  line?: string
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** The short description shown on a step card. Plain words. */
export function nodeSummary(
  node: WorkflowNode,
  toolName: (id: string) => string = (id) => id
): NodeSummary {
  switch (node.kind) {
    case 'trigger': {
      const c = node.config
      if (c.type === 'schedule') return { chips: [], line: describeCron(c.cron) }
      if (c.type === 'webhook')
        return { chips: [], line: `From a webhook · /hooks/${c.path.replace(/^\/+/, '')}` }
      const n = c.inputs?.length ?? 0
      return { chips: [], line: n ? `Run by hand · asks for ${plural(n, 'thing')}` : 'Run by hand' }
    }
    case 'agent': {
      const c = node.config
      const model = c.model.model
        ? `${PROVIDER_LABEL[c.model.provider]} · ${c.model.model}`
        : PROVIDER_LABEL[c.model.provider]
      const tools = c.tools.map(toolName)
      const shown = tools.slice(0, 2)
      const chips = [model, ...shown]
      if (tools.length > shown.length) chips.push(`+${tools.length - shown.length}`)
      if (c.skills.length) chips.push(plural(c.skills.length, 'skill'))
      if (c.outputFormat === 'json') chips.push('JSON')
      return { chips }
    }
    case 'human':
      return { chips: [], line: `Asks you for ${plural(node.config.fields.length, 'field')}` }
    case 'tool':
      return node.config.toolId
        ? { chips: [toolName(node.config.toolId)] }
        : { chips: [], line: 'Pick a tool' }
    case 'output':
      return { chips: [node.config.fileName || 'output'], line: undefined }
    case 'note':
      return { chips: [] }
  }
}

export interface PreviewContent {
  /** Up to `maxLines` lines of text. */
  lines: string[]
  /** True while the text is still streaming. */
  live: boolean
}

/** First lines of a step's output (or the tail of streamed text while it runs). */
export function previewText(state: NodeRunState | undefined, maxLines = 3): PreviewContent | null {
  if (!state) return null
  if (state.status === 'running' && state.streamText) {
    const lines = clean(state.streamText)
    return { lines: lines.slice(-maxLines), live: true }
  }
  if (state.status === 'failed' && state.error)
    return { lines: clean(state.error).slice(0, maxLines), live: false }
  const text = state.output?.text
  if (!text) return null
  return { lines: clean(text).slice(0, maxLines), live: false }
}

function clean(text: string): string[] {
  return text
    .split('\n')
    .map((l) =>
      l
        .replace(/^#+\s*/, '')
        .replace(/\*\*/g, '')
        .trim()
    )
    .filter(Boolean)
}
