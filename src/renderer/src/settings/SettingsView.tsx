import type { MainView } from '@/store/ui-store'
import { ProvidersPage } from './ProvidersPage'
import { SkillsPage } from './SkillsPage'
import { ToolsPage } from './ToolsPage'

/** Skills, Tools and Settings (AI providers) pages. */
export function SettingsView({ page }: { page: Exclude<MainView, 'canvas' | 'library'> }) {
  if (page === 'skills') return <SkillsPage />
  if (page === 'tools') return <ToolsPage />
  return <ProvidersPage />
}
