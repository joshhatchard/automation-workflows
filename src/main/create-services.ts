import { DefaultProviderRegistry, DEFAULT_AI_SETTINGS } from './ai'
import { AiWorkflowBuilder } from './builder'
import { DagRunEngine } from './engine'
import { dataPaths } from './paths'
import type { Services } from './services'
import { FolderSkillStore } from './skills'
import {
  FsArtifactStore,
  JsonRunStore,
  JsonSettingsStore,
  JsonTriggerStore,
  JsonVersionStore,
  JsonWorkflowStore
} from './storage'
import { DefaultToolRegistry } from './tools'
import { join } from 'node:path'
import type { AiSettings } from '@shared/types'

export interface SecretBox {
  get(): Promise<string | null>
  set(v: string | null): Promise<void>
}

/** Wire every service. Pure Node: no Electron imports, so tests can call it. */
export type AppServices = Services & {
  /** Concrete stores, for storage housekeeping (pruning) that isn't on the interfaces. */
  runStore: JsonRunStore
  artifactStore: FsArtifactStore
}

export function createServices(root: string, secrets: SecretBox): AppServices {
  const p = dataPaths(root)
  const workflows = new JsonWorkflowStore(p.workflows)
  const runs = new JsonRunStore(p.runs)
  const artifacts = new FsArtifactStore(p.artifacts)
  const versions = new JsonVersionStore(p.versions)
  const triggers = new JsonTriggerStore(p.triggers)
  const settings = new JsonSettingsStore<AiSettings>(
    join(p.settings, 'ai.json'),
    DEFAULT_AI_SETTINGS
  )
  const providers = new DefaultProviderRegistry(settings, secrets)
  const tools = new DefaultToolRegistry({ dir: join(root, 'tools') })
  const skills = new FolderSkillStore(p.skills)
  const engine = new DagRunEngine({ runs, artifacts, tools, skills, providers, workRoot: p.work })
  const builder = new AiWorkflowBuilder({ providers, tools, skills })
  return {
    dataDir: root,
    workflows,
    runs,
    artifacts,
    versions,
    triggers,
    providers,
    builder,
    tools,
    skills,
    engine,
    runStore: runs,
    artifactStore: artifacts
  }
}
