import { NODE_KIND_META } from '@shared/factory'
import type { Workflow, WorkflowNode } from '@shared/types'

export interface StepMatch {
  node: WorkflowNode
  /** Where the words matched, for the result line. */
  where: 'name' | 'key' | 'kind' | 'text'
}

/** Text a step can be found by, besides its name and key. */
function bodyText(n: WorkflowNode): string {
  switch (n.kind) {
    case 'agent':
      return `${n.config.instructions} ${n.config.saveAs ?? ''}`
    case 'human':
      return `${n.config.instructions} ${n.config.fields.map((f) => f.label).join(' ')}`
    case 'tool':
      return n.config.toolId
    case 'output':
      return n.config.fileName
    case 'note':
      return n.config.text
    case 'trigger':
      return n.config.type === 'manual' ? (n.config.inputs ?? []).map((f) => f.label).join(' ') : ''
  }
}

/**
 * Steps matching `query`, best first: name starts with it, then name
 * contains it, then key, then kind ("agent", "your input"), then the step's
 * own text (instructions, fields, file name, note text). Every word must match.
 */
export function searchSteps(wf: Workflow, query: string, limit = 8): StepMatch[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const scored: { m: StepMatch; score: number; i: number }[] = []
  wf.nodes.forEach((n, i) => {
    const name = n.label.toLowerCase()
    const key = n.key.toLowerCase()
    const kind = `${n.kind} ${NODE_KIND_META[n.kind].label}`.toLowerCase()
    const body = (n.description ?? '').toLowerCase() + ' ' + bodyText(n).toLowerCase()
    const all = `${name} ${key} ${kind} ${body}`
    if (!words.every((w) => all.includes(w))) return
    const q = words.join(' ')
    let score: number
    let where: StepMatch['where']
    if (name.startsWith(q)) [score, where] = [0, 'name']
    else if (words.every((w) => name.includes(w))) [score, where] = [1, 'name']
    else if (words.every((w) => key.includes(w))) [score, where] = [2, 'key']
    else if (words.every((w) => kind.includes(w))) [score, where] = [3, 'kind']
    else [score, where] = [4, 'text']
    scored.push({ m: { node: n, where }, score, i })
  })
  return scored
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, limit)
    .map((s) => s.m)
}
