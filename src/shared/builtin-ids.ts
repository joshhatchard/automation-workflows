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
  'text_to_speech',
  'tiktok_outliers',
  'hook_bank',
  'honix_save_choices',
  'honix_next_script',
  'honix_check_scripts',
  'honix_prepare_review',
  'honix_finish_build',
  'reel_engine_cast',
  'reel_engine_make',
  'reel_engine_fix',
  'save_reel'
] as const
export type BuiltinToolId = (typeof BUILTIN_TOOL_IDS)[number]
