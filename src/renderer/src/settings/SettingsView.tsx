import type { MainView } from '@/store/ui-store'

/** Placeholder. Tools/skills workstream: AI providers, tools, MCP servers and skills pages. */
export function SettingsView({ page }: { page: Exclude<MainView, 'canvas' | 'library'> }) {
  return <div className="p-6 text-fg-3">{page} page is coming.</div>
}
