import { create } from 'zustand'
import type {
  AiSettings,
  ModelOption,
  ProviderId,
  ProviderStatus,
  Skill,
  ToolDefinition
} from '@shared/types'
import { api } from '@/lib/api'

/**
 * Providers, skills and tools the inspector offers in its pickers. Loaded once
 * when the inspector first shows a step, refreshed on demand.
 */
interface CatalogState {
  providers: ProviderStatus[]
  skills: Skill[]
  tools: ToolDefinition[]
  /** App-wide AI settings, for showing what "default" resolves to. */
  settings: AiSettings | null
  loaded: boolean
  loading: boolean
  error: string | null
  /** Models each provider offers, loaded on first use. Missing = not loaded yet. */
  models: Partial<Record<ProviderId, ModelOption[]>>
  load(force?: boolean): Promise<void>
  loadModels(provider: ProviderId, force?: boolean): Promise<void>
}

const modelRequests = new Map<ProviderId, Promise<void>>()

export const useCatalogStore = create<CatalogState>((set, get) => ({
  providers: [],
  skills: [],
  tools: [],
  settings: null,
  loaded: false,
  loading: false,
  error: null,
  models: {},
  loadModels(provider, force) {
    if (!force && (get().models[provider] || modelRequests.has(provider)))
      return modelRequests.get(provider) ?? Promise.resolve()
    const req = Promise.resolve()
      .then(() => api.ai.models(provider))
      .catch(() => [] as ModelOption[])
      .then((list) => {
        set((s) => ({ models: { ...s.models, [provider]: list } }))
      })
      .finally(() => modelRequests.delete(provider))
    modelRequests.set(provider, req)
    return req
  },
  async load(force) {
    if (get().loading || (get().loaded && !force)) return
    set({ loading: true })
    const [providers, skills, tools, settings] = await Promise.allSettled([
      api.ai.providers(),
      api.skills.list(),
      api.tools.list(),
      Promise.resolve().then(() => api.ai.getSettings())
    ])
    const failed = [providers, skills, tools].find((r) => r.status === 'rejected')
    set({
      providers: providers.status === 'fulfilled' ? providers.value : get().providers,
      skills: skills.status === 'fulfilled' ? skills.value : get().skills,
      tools: tools.status === 'fulfilled' ? tools.value : get().tools,
      settings: settings.status === 'fulfilled' ? settings.value : get().settings,
      loaded: true,
      loading: false,
      error: failed ? String((failed as PromiseRejectedResult).reason?.message ?? failed) : null
    })
  }
}))
