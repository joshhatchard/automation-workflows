import type { ToolDefinition, Workflow } from '@shared/types'
import type { DraftPatch } from './draft'
import { explainWorkflow } from './explain'
import { parseRequest } from './requests'

/**
 * Offline answer for the "Dry run (no AI)" provider: a small, predictable
 * change so the chat, preview and Apply can be tried without spending
 * anything. Adds one agent (and an output on a blank workflow) after the
 * last step.
 */
export function dryRunDraft(
  request: string,
  wf: Workflow,
  tools: Pick<ToolDefinition, 'id' | 'name'>[] = []
): DraftPatch {
  const parsed = parseRequest(request)
  const short = parsed.text.replace(/\s+/g, ' ').slice(0, 60)
  if (parsed.kind === 'explain') return { summary: explainWorkflow(wf, tools), ops: [] }
  if (parsed.kind === 'fix') {
    const error = parsed.text.match(/Error: (.*)/)?.[1]?.slice(0, 160) ?? 'no error text'
    return {
      summary: `Dry run: I can’t work out a fix without a real AI. The error was: ${error}. Pick Claude Code, Codex or the Anthropic API and ask again.`,
      ops: []
    }
  }
  if (parsed.focus && wf.nodes.some((n) => n.key === parsed.focus!.key)) {
    return {
      summary: `Dry run: noted "${short}" on ${parsed.focus.label}. Pick Claude Code, Codex or the Anthropic API for a real change.`,
      ops: [
        {
          op: 'updateNode',
          key: parsed.focus.key,
          description: `Dry run note: ${parsed.text.replace(/\s+/g, ' ').slice(0, 200)}`
        }
      ]
    }
  }
  const executable = wf.nodes.filter((n) => n.kind !== 'note')
  const sinks = executable.filter((n) => !wf.edges.some((e) => e.source === n.id))
  const last =
    sinks.sort((a, b) => b.position.x - a.position.x)[0] ??
    executable.find((n) => n.kind === 'trigger')
  const ask = parsed.text.replace(/\s+/g, ' ').slice(0, 200)
  const blank = executable.length <= 1

  const ops: DraftPatch['ops'] = [
    {
      op: 'addNode',
      kind: 'agent',
      key: 'draft_step',
      label: 'Draft step',
      ...(last ? { after: last.key } : {}),
      config: {
        instructions: `Do this: ${ask}`,
        outputFormat: 'markdown',
        model: { provider: 'mock' }
      }
    }
  ]
  if (blank) {
    ops.push({
      op: 'addNode',
      kind: 'output',
      key: 'save_result',
      label: 'Save result',
      after: 'draft_step',
      config: { format: 'markdown', fileName: 'result.md' }
    })
    ops.push({ op: 'setMeta', name: titleFrom(ask) })
  }
  return {
    summary: `Dry run: added a placeholder step for "${ask.slice(0, 60)}". Pick Claude Code, Codex or the Anthropic API for a real build.`,
    ops
  }
}

function titleFrom(ask: string): string {
  const words = ask.split(' ').slice(0, 6).join(' ')
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Untitled workflow'
}
