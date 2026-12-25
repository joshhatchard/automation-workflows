import {
  Bot,
  Frame,
  FileOutput,
  MousePointerClick,
  Play,
  StickyNote,
  UserRound,
  Workflow,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { topoSort, validateWorkflow } from '@shared/graph'
import type { NodeKind, Workflow as WorkflowDoc, WorkflowNode } from '@shared/types'
import { cn } from '@/lib/utils'
import { useWorkflowStore } from '@/store/workflow-store'
import { useCatalogStore } from './catalog-store'
import { STATUS_LABELS, STATUS_TONE } from './lib/format'
import { isSection, kindLabel } from './lib/kind'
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

/** Icon for a step; section notes get a frame. */
export function kindIcon(node: WorkflowNode): LucideIcon {
  return isSection(node) ? Frame : KIND_ICONS[node.kind]
}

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

  if (!workflow)
    return (
      <Empty icon={Workflow} title="No workflow open">
        Open one from the sidebar, or make a new one.
      </Empty>
    )
  if (ids.length > 1) {
    const picked = workflow.nodes.filter((n) => ids.includes(n.id))
    return (
      <StepPicker
        title={`${ids.length} steps selected`}
        hint="Pick one to see its setup."
        steps={picked}
      />
    )
  }
  if (!node) return <NothingSelected workflow={workflow} />
  // key by id so drafts and tab state reset when the selection changes
  return <NodeInspector key={node.id} node={node} />
}

function NodeInspector({ node }: { node: WorkflowNode }) {
  const [tab, setTab] = useState<Tab>('setup')
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const go = (next: Tab, focus = true) => {
    setTab(next)
    if (focus) tabRefs.current[next]?.focus()
  }
  // Arrow keys, Home and End move between tabs (the usual tablist keys).
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab)
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + TABS.length) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    go(TABS[to]!.id)
  }
  // Alt+1…n jumps to a tab from anywhere inside the inspector.
  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = tabForShortcut(e)
    if (n === null) return
    e.preventDefault()
    go(TABS[n]!.id, false)
  }
  const { state } = useNodeRun(node.id)
  const Icon = kindIcon(node)
  const hasOutput = !!state?.output || !!state?.streamText

  return (
    <div className="flex h-full flex-col" onKeyDown={onPanelKey}>
      <header className="border-b border-border px-3 pt-3">
        <div className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-fg-2" aria-hidden />
          <span className="text-[11px] text-fg-3">{kindLabel(node)}</span>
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
        <div
          role="tablist"
          aria-label="Step details"
          className="mt-2 flex gap-3"
          onKeyDown={onTabKey}
        >
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el
              }}
              id={`insp-tab-${t.id}`}
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="insp-tabpanel"
              tabIndex={tab === t.id ? 0 : -1}
              title={`${t.label} (Alt+${i + 1})`}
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
      <div
        role="tabpanel"
        id="insp-tabpanel"
        aria-labelledby={`insp-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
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

/** Alt+1…n (by physical key, so it works on every keyboard layout). */
export function tabForShortcut(e: {
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  code: string
}): number | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  const m = /^Digit([1-9])$/.exec(e.code)
  if (!m) return null
  const n = Number(m[1]) - 1
  return n < TABS.length ? n : null
}

/** Steps in run order (notes last), for pickers. */
export function stepsInOrder(wf: WorkflowDoc): WorkflowNode[] {
  const order = topoSort(wf) ?? []
  const rank = new Map(order.map((id, i) => [id, i]))
  return [...wf.nodes].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
      a.position.x - b.position.x
  )
}

function NothingSelected({ workflow }: { workflow: WorkflowDoc }) {
  const general = useMemo(() => validateWorkflow(workflow).filter((i) => !i.nodeId), [workflow])
  return (
    <div>
      <Empty icon={MousePointerClick} title="Select a step">
        Click a step on the canvas, or pick one here, to see and edit its setup.
      </Empty>
      {general.length > 0 && (
        <div className="space-y-1 px-3 pb-2">
          {general.map((i, n) => (
            <Notice key={n} tone={i.level === 'error' ? 'error' : 'warning'}>
              {i.message}
            </Notice>
          ))}
        </div>
      )}
      <StepList steps={stepsInOrder(workflow)} />
    </div>
  )
}

function StepPicker({
  title,
  hint,
  steps
}: {
  title: string
  hint: string
  steps: WorkflowNode[]
}) {
  return (
    <div>
      <Empty icon={MousePointerClick} title={title}>
        {hint}
      </Empty>
      <StepList steps={steps} />
    </div>
  )
}

/** Keyboard-friendly list of steps: Tab or arrow keys to move, Enter to open. */
function StepList({ steps }: { steps: WorkflowNode[] }) {
  const select = useWorkflowStore((s) => s.select)
  const list = useRef<HTMLUListElement>(null)
  const move = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...(list.current?.querySelectorAll('button') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      items[e.key === 'ArrowDown' ? Math.min(i + 1, items.length - 1) : Math.max(i - 1, 0)]
    if (next) {
      e.preventDefault()
      next.focus()
    }
  }
  if (steps.length === 0) return null
  return (
    <ul ref={list} aria-label="Steps" className="space-y-0.5 px-2 pb-3" onKeyDown={move}>
      {steps.map((n) => {
        const Icon = kindIcon(n)
        return (
          <li key={n.id}>
            <button
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-fg hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:outline-none"
              onClick={() => select([n.id])}
            >
              <Icon className="size-3.5 shrink-0 text-fg-3" aria-hidden />
              <span className="truncate">{n.label || 'Untitled step'}</span>
              <span className="ml-auto shrink-0 text-[10px] text-fg-3">{kindLabel(n)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
