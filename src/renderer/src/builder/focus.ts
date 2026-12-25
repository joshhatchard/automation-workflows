import type { WorkflowNode } from '@shared/types'

/**
 * Wraps a chat message so the builder knows it's about one selected step.
 * The main-process prompt explains this wording; its tests use the same text
 * (src/main/builder/recorded.test.ts), so change both together.
 */
export function focusPrompt(node: Pick<WorkflowNode, 'label' | 'key'>, text: string): string {
  return `About the selected step "${node.label}" (key: ${node.key}). Change only this step unless I say otherwise.\n\n${text.trim()}`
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
