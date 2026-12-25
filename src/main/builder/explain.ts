import { topoSort } from '@shared/graph'
import type { ToolDefinition, Workflow, WorkflowNode } from '@shared/types'

/**
 * A plain-words walk through the workflow, one line per step in run order,
 * made without AI. Used by the dry run; the real AI writes its own.
 */
export function explainWorkflow(
  wf: Workflow,
  tools: Pick<ToolDefinition, 'id' | 'name'>[] = []
): string {
  const order = topoSort(wf) ?? wf.nodes.filter((n) => n.kind !== 'note').map((n) => n.id)
  const byId = new Map(wf.nodes.map((n) => [n.id, n]))
  const toolName = (id: string) => tools.find((t) => t.id === id)?.name.toLowerCase() ?? id
  const lines = order
    .map((id) => byId.get(id))
    .filter((n): n is WorkflowNode => !!n)
    .map(
      (n, i) => `${i + 1}. ${n.label}${n.disabled ? ' (turned off)' : ''}: ${describe(n, toolName)}`
    )
  const head = `“${wf.name}” has ${lines.length} ${lines.length === 1 ? 'step' : 'steps'}.`
  return [head, ...lines].join('\n')
}

function describe(n: WorkflowNode, toolName: (id: string) => string): string {
  switch (n.kind) {
    case 'trigger': {
      if (n.config.type !== 'manual') return 'starts the run.'
      const inputs = n.config.inputs ?? []
      return inputs.length
        ? `you press Run and fill in ${list(inputs.map((f) => f.label.toLowerCase()))}.`
        : 'you press Run.'
    }
    case 'agent': {
      const what = firstSentence(n.config.instructions) || 'an AI step with no instructions yet.'
      const extras = n.config.tools.length
        ? ` It can use ${list(n.config.tools.map(toolName))}.`
        : ''
      const file = n.config.saveAs ? ` Saves ${n.config.saveAs}.` : ''
      return `${what}${extras}${file}`
    }
    case 'human': {
      const what = firstSentence(n.config.instructions)
      const fields = n.config.fields.map((f) => f.label.toLowerCase())
      return `the run waits for you${fields.length ? ` to fill in ${list(fields)}` : ''}.${what ? ` ${what}` : ''}`
    }
    case 'tool':
      return n.config.toolId
        ? `runs ${toolName(n.config.toolId)}, no AI.`
        : 'a tool step with no tool picked yet.'
    case 'output':
      return `saves the result as ${n.config.fileName}.`
    case 'note':
      return n.config.text
  }
}

function firstSentence(text: string): string {
  const clean = text
    .replace(/\{\{[^}]*\}\}/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((x) => x.trim()) ?? [clean]
  // "You are a researcher." says who, not what: prefer the next sentence when there is one.
  const what = sentences.find((x) => !/^(you are|you're|act as|as an?\b)/i.test(x)) ?? sentences[0]!
  return what.length > 160 ? `${what.slice(0, 157)}…` : /[.!?]$/.test(what) ? what : `${what}.`
}

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}
