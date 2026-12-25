import { newId, nowIso } from './ids'
import { slugifyKey, uniqueKey } from './keys'
import {
  WORKFLOW_SCHEMA_VERSION,
  type NodeKind,
  type NodeOfKind,
  type Workflow,
  type WorkflowEdge,
  type WorkflowNode,
  type XY
} from './types'

export const NODE_KIND_META: Record<NodeKind, { label: string; description: string }> = {
  trigger: { label: 'Start', description: 'How the workflow begins. Run it by hand for now.' },
  agent: {
    label: 'Agent',
    description: 'An AI step with its own instructions, model, skills and tools.'
  },
  human: { label: 'Your input', description: 'Pauses the run until you fill something in.' },
  tool: { label: 'Tool', description: 'Runs one tool directly, without AI.' },
  output: { label: 'Output', description: 'Saves results as a file you can keep.' },
  note: { label: 'Note', description: 'A sticky note on the canvas. Never runs.' }
}

export function defaultConfig<K extends NodeKind>(kind: K): NodeOfKind<K>['config'] {
  const configs: { [P in NodeKind]: NodeOfKind<P>['config'] } = {
    trigger: { type: 'manual' },
    agent: {
      instructions: '',
      inputTemplate: '{{input}}',
      model: { provider: 'claude-code' },
      skills: [],
      tools: [],
      outputFormat: 'markdown'
    },
    human: {
      instructions: '',
      fields: [{ key: 'answer', label: 'Your answer', type: 'longtext', required: true }],
      showUpstream: true
    },
    tool: { toolId: '', params: {} },
    output: { template: '{{input}}', format: 'markdown', fileName: 'output.md' },
    note: { text: '' }
  }
  return configs[kind] as NodeOfKind<K>['config']
}

export function createNode<K extends NodeKind>(
  kind: K,
  opts: {
    position?: XY
    label?: string
    takenKeys?: Iterable<string>
    config?: Partial<NodeOfKind<K>['config']>
  } = {}
): NodeOfKind<K> {
  const label = opts.label ?? NODE_KIND_META[kind].label
  return {
    id: newId(),
    kind,
    label,
    key: uniqueKey(slugifyKey(label), opts.takenKeys ?? []),
    position: opts.position ?? { x: 0, y: 0 },
    config: { ...defaultConfig(kind), ...(opts.config ?? {}) }
  } as unknown as NodeOfKind<K>
}

export function createEdge(source: string, target: string): WorkflowEdge {
  return { id: newId(), source, target }
}

export function createWorkflow(name = 'Untitled workflow'): Workflow {
  const now = nowIso()
  const start = createNode('trigger', { position: { x: 0, y: 0 } })
  return {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    id: newId(),
    name,
    nodes: [start],
    edges: [],
    createdAt: now,
    updatedAt: now,
    lastEditedBy: 'user'
  }
}

/** Give every node and edge fresh ids (duplicate, import-as-copy, template build). */
export function reId(wf: Workflow): Workflow {
  const map = new Map<string, string>()
  const nodes: WorkflowNode[] = wf.nodes.map((n) => {
    const id = newId()
    map.set(n.id, id)
    return { ...n, id }
  })
  const edges = wf.edges.map((e) => ({
    ...e,
    id: newId(),
    source: map.get(e.source) ?? e.source,
    target: map.get(e.target) ?? e.target
  }))
  const now = nowIso()
  return { ...wf, id: newId(), nodes, edges, createdAt: now, updatedAt: now }
}
