import { ReactFlowProvider } from '@xyflow/react'
import { useEffect } from 'react'
import { BuilderPanel } from '@/builder/BuilderPanel'
import { Canvas } from '@/canvas/Canvas'
import { Inspector } from '@/inspector/Inspector'
import { LibraryView } from '@/library/LibraryView'
import { RunPanel } from '@/run/RunPanel'
import { SettingsView } from '@/settings/SettingsView'
import { subscribeToRunEvents } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'

export function App() {
  const { view, rightPanel } = useUiStore()
  useEffect(() => subscribeToRunEvents(), [])

  return (
    <ReactFlowProvider>
      <div className="flex h-full">
        <Sidebar />
        <main className="flex min-w-0 flex-1 flex-col">
          {view === 'canvas' ? (
            <>
              <TopBar />
              <div className="flex min-h-0 flex-1">
                <div className="relative min-w-0 flex-1 bg-canvas">
                  <Canvas />
                  <RunPanel />
                </div>
                {rightPanel !== 'none' && (
                  <aside className="w-80 shrink-0 overflow-y-auto border-l border-border bg-panel">
                    {rightPanel === 'builder' ? <BuilderPanel /> : <Inspector />}
                  </aside>
                )}
              </div>
            </>
          ) : view === 'library' ? (
            <LibraryView />
          ) : (
            <SettingsView page={view} />
          )}
        </main>
      </div>
    </ReactFlowProvider>
  )
}
