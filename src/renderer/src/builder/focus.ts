import type { WorkflowNode } from '@shared/types'

/**
 * Wraps a chat message so the builder knows it's about one selected step.
 * The main-process prompt explains this wording; its tests use the same text
 * (src/main/builder/recorded.test.ts), so change both together.
 */
export function focusPrompt(node: Pick<WorkflowNode, 'label' | 'key'>, text: string): string {
  return `About the selected step "${node.label}" (key: ${node.key}). Change only this step unless I say otherwise.\n\n${text.trim()}`
}

/** "Explain this workflow": changes nothing; the answer is a line per step. */
export const EXPLAIN_PROMPT =
  "Explain this workflow in plain words, one short line per step in the order it runs. Don't change anything."

/** How much of a failed step's log goes to the AI. */
const LOG_LINES = 15
const LOG_CHARS = 2000

/** "Fix with AI": the failed step's error and its last log lines, about that step. */
export function fixPrompt(
  node: Pick<WorkflowNode, 'label' | 'key'>,
  error: string,
  logs: { level: string; message: string }[]
): string {
  const tail = logs
    .slice(-LOG_LINES)
    .map((l) => `[${l.level}] ${l.message}`)
    .join('\n')
    .slice(-LOG_CHARS)
  return focusPrompt(
    node,
    `This step failed in the last run.\nError: ${error.trim() || 'no error message'}\nLast log lines:\n${tail}\n\nFind the cause and change the workflow so it works. If changing the workflow can't fix it, make no changes and tell me what I need to do.`
  )
}

/** Starter prompts, by what the chat is pointed at. */
export const STARTERS = {
  /** No workflow yet, or only the start step. */
  new: [
    'Find 20 viral reels in my niche, let me pick 5, then write hooks and scripts for them',
    'Research problems people post about on Reddit for a topic, let me pick the best, then summarise them',
    'Take a YouTube link, pull out the key moments, and write 5 short clips with captions',
    'Turn my rough notes into a LinkedIn post, let me approve it, then save it'
  ],
  /** A workflow with steps, nothing selected. */
  edit: [
    'Add a step at the end that writes 3 captions for each result',
    'Add a step where I approve the result before it’s saved',
    'Make every agent answer in fewer words',
    'Explain any step that has no instructions yet and fill them in'
  ],
  /** One step selected. */
  step: [
    'Use Sonnet for this step',
    'Add web search to this step',
    'Make this step’s answer shorter',
    'Rewrite this step’s instructions so they’re clearer'
  ]
} as const
