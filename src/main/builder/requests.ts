/**
 * The chat panel (src/renderer/src/builder/focus.ts) writes a few kinds of
 * request in fixed words. The prompt rules explain them to the AI, and the dry
 * run uses these to answer sensibly offline. Change both sides together.
 */
export const EXPLAIN_REQUEST = 'Explain this workflow in plain words'
export const FIX_REQUEST = 'This step failed in the last run.'

const FOCUS =
  /About the selected step "([^"\n]*)" \(key: ([a-z0-9_]+)\)\. Change only this step unless I say otherwise\.\n\n/

export interface ParsedRequest {
  kind: 'build' | 'explain' | 'fix'
  /** The selected step, when the request is about one. */
  focus?: { label: string; key: string }
  /** The request without the selected-step line. */
  text: string
}

export function parseRequest(prompt: string): ParsedRequest {
  const m = prompt.match(FOCUS)
  const text = (m ? prompt.replace(FOCUS, '') : prompt).trim()
  const kind = text.startsWith(EXPLAIN_REQUEST)
    ? 'explain'
    : text.includes(FIX_REQUEST)
      ? 'fix'
      : 'build'
  return { kind, text, ...(m ? { focus: { label: m[1]!, key: m[2]! } } : {}) }
}
