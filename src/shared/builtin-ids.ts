/**
 * Ids of the built-in tools. Templates and the AI builder refer to these; the
 * tools workstream implements them in src/main/tools/builtin/.
 */
export const BUILTIN_TOOL_IDS = [
  'web_search',
  'web_fetch',
  'file_read',
  'file_write',
  'video_download',
  'video_frames',
  'text_to_speech'
] as const
export type BuiltinToolId = (typeof BUILTIN_TOOL_IDS)[number]
