import { create } from 'zustand'
import type { ProviderStatus, Skill, ToolDefinition } from '@shared/types'
import { api } from '@/lib/api'

/**
 * Providers, skills and tools the inspector offers in its pickers. Loaded once
 * when the inspector first shows a step, refreshed on demand.
 */
interface CatalogState {
  providers: ProviderStatus[]
  skills: Skill[]
  tools: ToolDefinition[]
  loaded: boolean
  loading: boolean
  error: string | null
  load(force?: boolean): Promise<void>
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  providers: [],
  skills: [],
  tools: [],
  loaded: false,
  loading: false,
  error: null,
  async load(force) {
    if (get().loading || (get().loaded && !force)) return
    set({ loading: true })
    const [providers, skills, tools] = await Promise.allSettled([
      api.ai.providers(),
      api.skills.list(),
      api.tools.list()
    ])
    const failed = [providers, skills, tools].find((r) => r.status === 'rejected')
    set({
      providers: providers.status === 'fulfilled' ? providers.value : get().providers,
      skills: skills.status === 'fulfilled' ? skills.value : get().skills,
      tools: tools.status === 'fulfilled' ? tools.value : get().tools,
      loaded: true,
      loading: false,
      error: failed ? String((failed as PromiseRejectedResult).reason?.message ?? failed) : null
    })
  }
}))
