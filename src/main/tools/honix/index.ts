import type { ToolHandler } from '@shared/types'
import { hookBankTool } from './bank'
import type { HonixDeps } from './deps'
import { tiktokOutliersTool } from './outliers'
import { reelEngineFixTool, reelEngineMakeTool, saveReelTool } from './reel'

export type { HonixDeps } from './deps'

export function createHonixHandlers(deps: HonixDeps): ToolHandler[] {
  return [
    tiktokOutliersTool(deps),
    hookBankTool(deps),
    reelEngineMakeTool(deps),
    reelEngineFixTool(deps),
    saveReelTool(deps)
  ]
}
