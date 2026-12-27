import { DefaultProviderRegistry, DEFAULT_AI_SETTINGS } from './ai'
import { AiWorkflowBuilder } from './builder'
import {
  DagRunEngine,
  DEFAULT_TRIGGER_SETTINGS,
  notifyOnChange,
  TriggerService,
  type TriggerSettings
} from './engine'
import { dataPaths } from './paths'
import type { SecretBox, Services } from './services'
import { FolderSkillStore } from './skills'
import {
  FsArtifactStore,
  JsonRunStore,
  JsonSettingsStore,
  JsonVersionStore,
  JsonWorkflowStore
} from './storage'
import { DefaultToolRegistry } from './tools'
import { HonixBuildChain } from './tools/honix/build-chain'
import { join } from 'node:path'
import type { AiSettings } from '@shared/types'

export type { SecretBox } from './services'

const NO_SECRET: SecretBox = {
  get: async () => null,
  set: async () => {
    throw new Error('This computer has no secure storage for keys.')
  }
}

/** Wire every service. Pure Node: no Electron imports, so tests can call it. */
export type AppServices = Services & {
  /** Concrete stores, for storage housekeeping (pruning) that isn't on the interfaces. */
  runStore: JsonRunStore
  artifactStore: FsArtifactStore
  /** Schedules and webhooks (started by the app shell; see src/main/engine/triggers). */
  triggers: TriggerService
  /** Continues approved Honix builds after their preceding run settles. */
  honixBuildChain: HonixBuildChain
}

export function createServices(
  root: string,
  secrets: SecretBox,
  reelSecret: SecretBox = NO_SECRET
): AppServices {
  // The environment variable wins, for tests and headless use.
  const reelEngineKey: SecretBox = {
    get: async () => process.env['FLOWBOARD_REEL_ENGINE_KEY'] || reelSecret.get(),
    set: (v) => reelSecret.set(v)
  }
  const p = dataPaths(root)
  // Saves and deletes refresh triggers, so a new schedule or webhook takes effect at once.
  // (`triggers` is created below; saves only happen after this function returns.)
  const workflows = notifyOnChange(new JsonWorkflowStore(p.workflows), () => triggers.refreshSoon())
  const runs = new JsonRunStore(p.runs)
  const artifacts = new FsArtifactStore(p.artifacts)
  const versions = new JsonVersionStore(p.versions)
  const settings = new JsonSettingsStore<AiSettings>(
    join(p.settings, 'ai.json'),
    DEFAULT_AI_SETTINGS
  )
  const providers = new DefaultProviderRegistry(settings, secrets)
  const tools = new DefaultToolRegistry({
    dir: join(root, 'tools'),
    reelEngineKey: reelEngineKey.get
  })
  const skills = new FolderSkillStore(p.skills)
  const engine = new DagRunEngine({ runs, artifacts, tools, skills, providers, workRoot: p.work })
  const builder = new AiWorkflowBuilder({ providers, tools, skills })
  const triggers = new TriggerService({
    workflows,
    engine,
    settings: new JsonSettingsStore<TriggerSettings>(
      join(p.settings, 'triggers.json'),
      DEFAULT_TRIGGER_SETTINGS
    )
  })
  const honixBuildChain = new HonixBuildChain({
    // Where the tool registry keeps the reel tools' files.
    dataDir: join(root, 'tools', 'reels'),
    workflows,
    engine
  })
  return {
    dataDir: root,
    workflows,
    runs,
    artifacts,
    versions,
    providers,
    builder,
    tools,
    skills,
    engine,
    runStore: runs,
    artifactStore: artifacts,
    triggers,
    honixBuildChain,
    reelEngineKey
  }
}
