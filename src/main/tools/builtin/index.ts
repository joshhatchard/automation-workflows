import type { ToolHandler } from '@shared/types'
import type { BuiltinDeps } from './deps'
import { fileReadTool, fileWriteTool } from './files'
import { videoDownloadTool, videoFramesTool } from './media'
import { textToSpeechTool } from './speech'
import { webFetchTool, webSearchTool } from './web'

export type { BuiltinDeps } from './deps'
export { TOOL_FILES_DIR } from './deps'

/** Every built-in handler, in the order the Tools page shows them. */
export function createBuiltinHandlers(deps: BuiltinDeps): ToolHandler[] {
  return [
    webSearchTool(deps),
    webFetchTool(deps),
    fileReadTool(),
    fileWriteTool(),
    videoDownloadTool(deps),
    videoFramesTool(deps),
    textToSpeechTool(deps)
  ]
}
