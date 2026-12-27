/** Limits Reel Engine can safely turn into a short reel. */
export const HONIX_MAX_SCRIPT_WORDS = 130
export const HONIX_MAX_SCRIPT_LINES = 14

/** Plain-words problems with a script, or an empty string. */
export function honixScriptProblem(
  script: string,
  limits: { maxWords?: number; maxLines?: number } = {}
): string {
  const maxWords = limits.maxWords ?? HONIX_MAX_SCRIPT_WORDS
  const maxLines = limits.maxLines ?? HONIX_MAX_SCRIPT_LINES
  const lines = script.split('\n').filter((line) => line.trim())
  const words = lines.join(' ').split(/\s+/).filter(Boolean)
  if (!words.length) return 'The script is empty.'
  if (lines.length > maxLines) return `The script has ${lines.length} lines (most ${maxLines}).`
  if (words.length > maxWords) return `The script has ${words.length} words (most ${maxWords}).`
  if (script.includes('\u2014')) return 'The script has an em dash.'
  return ''
}
