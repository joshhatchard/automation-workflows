import type { Workflow } from '@shared/types'
import type { DraftPatch } from './draft'

/**
 * Offline answer for the "Dry run (no AI)" provider: a small, predictable
 * change so the chat, preview and Apply can be tried without spending
 * anything. Adds one agent (and an output on a blank workflow) after the
 * last step.
 */
export function dryRunDraft(request: string, wf: Workflow): DraftPatch {
  const executable = wf.nodes.filter((n) => n.kind !== 'note')
  const sinks = executable.filter((n) => !wf.edges.some((e) => e.source === n.id))
  const last =
    sinks.sort((a, b) => b.position.x - a.position.x)[0] ??
    executable.find((n) => n.kind === 'trigger')
  const ask = request.trim().replace(/\s+/g, ' ').slice(0, 200)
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
