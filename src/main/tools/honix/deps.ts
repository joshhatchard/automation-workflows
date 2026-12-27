import { setTimeout as delay } from 'node:timers/promises'
import type { BuiltinDeps } from '../builtin/deps'

/** What the reel pipeline tools need on top of the other built-ins. */
export interface HonixDeps extends BuiltinDeps {
  /** The app's data folder; the hook bank and content map live in it. */
  dataDir: string
  reelEngineKey(): Promise<string | null>
  sleep?(ms: number, signal: AbortSignal): Promise<void>
}

export async function pause(deps: HonixDeps, ms: number, signal: AbortSignal): Promise<void> {
  if (deps.sleep) return deps.sleep(ms, signal)
  await delay(ms, undefined, { signal })
}
