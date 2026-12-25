import { Bot, FileOutput, Play, StickyNote, UserRound, Wrench, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NODE_KIND_META } from '@shared/factory'
import { validateWorkflow } from '@shared/graph'
import type { NodeKind, WorkflowNode } from '@shared/types'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCatalogStore } from './catalog-store'
import { STATUS_LABELS, STATUS_TONE } from './lib/format'
import { InputTab, LogsTab, OutputTab } from './run/RunTabs'
import { TestTab } from './run/TestTab'
import { useNodeRun } from './run/use-node-run'
import { AgentSetup } from './setup/AgentSetup'
import { CommonSetup } from './setup/CommonSetup'
import { HumanSetup } from './setup/HumanSetup'
import { NoteSetup } from './setup/NoteSetup'
import { OutputSetup } from './setup/OutputSetup'
import { ToolSetup } from './setup/ToolSetup'
import { TriggerSetup } from './setup/TriggerSetup'
import { Chip, Empty, Notice } from './ui'

export const KIND_ICONS: Record<NodeKind, LucideIcon> = {
  trigger: Play,
  agent: Bot,
  human: UserRound,
  tool: Wrench,
  output: FileOutput,
  note: StickyNote
}

type Tab = 'setup' | 'input' | 'output' | 'logs' | 'test'
const TABS: { id: Tab; label: string }[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'input', label: 'Input' },
  { id: 'output', label: 'Output' },
  { id: 'logs', label: 'Logs' },
  { id: 'test', label: 'Test' }
]

/** Right panel: everything about the selected step, all of it editable. */
export function Inspector() {
  const workflow = useWorkflowStore((s) => s.workflow)
  const ids = useWorkflowStore((s) => s.selectedNodeIds)
  const load = useCatalogStore((s) => s.load)
  const node = ids.length === 1 ? workflow?.nodes.find((n) => n.id === ids[0]) : undefined

  useEffect(() => {
    if (node?.id) void load()
  }, [node?.id, load])

  if (!workflow) return <Empty>Open a workflow to get started.</Empty>
  if (ids.length > 1) return <Empty>{ids.length} steps selected. Pick one to see its setup.</Empty>
  if (!node) return <Empty>Select a step to see its setup.</Empty>
  // key by id so drafts and tab state reset when the selection changes
  return <NodeInspector key={node.id} node={node} />
}

function NodeInspector({ node }: { node: WorkflowNode }) {
  const [tab, setTab] = useState<Tab>('setup')
  const { state } = useNodeRun(node.id)
  const Icon = KIND_ICONS[node.kind]
  const hasOutput = !!state?.output || !!state?.streamText

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-border px-3 pt-3">
        <div className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-fg-2" aria-hidden />
          <span className="text-[11px] text-fg-3">{NODE_KIND_META[node.kind].label}</span>
          {state && state.status !== 'idle' && (
            <Chip className={cn('ml-auto', STATUS_TONE[state.status])}>
              {STATUS_LABELS[state.status]}
            </Chip>
          )}
        </div>
        <h2 className="mt-1 truncate text-sm font-semibold" title={node.label}>
          {node.label || 'Untitled step'}
        </h2>
        {node.kind !== 'note' && (
          <code className="font-mono text-[10px] text-fg-3">{node.key}</code>
        )}
        <div role="tablist" aria-label="Step details" className="mt-2 flex gap-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'relative -mb-px border-b-2 pb-1.5 text-xs',
                tab === t.id
                  ? 'border-accent text-fg'
                  : 'border-transparent text-fg-3 hover:text-fg-2'
              )}
            >
              {t.label}
              {t.id === 'output' && hasOutput && (
                <span className="absolute -right-1.5 top-0 size-1.5 rounded-full bg-ok" />
              )}
              {t.id === 'logs' && state?.status === 'failed' && (
                <span className="absolute -right-1.5 top-0 size-1.5 rounded-full bg-err" />
              )}
            </button>
          ))}
        </div>
      </header>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'setup' && <SetupTab node={node} />}
        {tab === 'input' && <InputTab node={node} />}
        {tab === 'output' && <OutputTab node={node} />}
        {tab === 'logs' && <LogsTab node={node} />}
        {tab === 'test' && <TestTab node={node} onStarted={() => setTab('output')} />}
      </div>
    </div>
  )
}

function SetupTab({ node }: { node: WorkflowNode }) {
  const workflow = useWorkflowStore((s) => s.workflow)
  const issues = useMemo(
    () => (workflow ? validateWorkflow(workflow).filter((i) => i.nodeId === node.id) : []),
    [workflow, node.id]
  )
  return (
    <div>
      {issues.length > 0 && (
        <div className="space-y-1 border-b border-border px-3 py-2">
          {issues.map((i, n) => (
            <Notice key={n} tone={i.level === 'error' ? 'error' : 'warning'}>
              {i.message}
            </Notice>
          ))}
        </div>
      )}
      <CommonSetup node={node} />
      <KindSetup node={node} />
    </div>
  )
}

function KindSetup({ node }: { node: WorkflowNode }) {
  switch (node.kind) {
    case 'agent':
      return <AgentSetup node={node} />
    case 'human':
      return <HumanSetup node={node} />
    case 'tool':
      return <ToolSetup node={node} />
    case 'trigger':
      return <TriggerSetup node={node} />
    case 'output':
      return <OutputSetup node={node} />
    case 'note':
      return <NoteSetup node={node} />
  }
}
