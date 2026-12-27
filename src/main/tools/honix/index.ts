import type { ToolHandler } from '@shared/types'
import {
  finishHonixBuildTool,
  checkHonixScriptsTool,
  hookBankTool,
  honixReaderScriptsTool,
  nextHonixScriptTool,
  prepareHonixReviewTool,
  saveHonixChoicesTool
} from './bank'
import { reelEngineCastTool } from './cast'
import type { HonixDeps } from './deps'
import { tiktokOutliersTool } from './outliers'
import { reelEngineFixTool, reelEngineMakeTool, saveReelTool } from './reel'

export type { HonixDeps } from './deps'

export function createHonixHandlers(deps: HonixDeps): ToolHandler[] {
  return [
    tiktokOutliersTool(deps),
    hookBankTool(deps),
    honixReaderScriptsTool(),
    saveHonixChoicesTool(deps),
    nextHonixScriptTool(deps),
    checkHonixScriptsTool(),
    prepareHonixReviewTool(),
    finishHonixBuildTool(deps),
    reelEngineCastTool(deps),
    reelEngineMakeTool(deps),
    reelEngineFixTool(deps),
    saveReelTool(deps)
  ]
}
