import { ReactFlowProvider } from '@xyflow/react'
import { useEffect } from 'react'
import { BuilderPanel } from '@/builder/BuilderPanel'
import { Canvas } from '@/canvas/Canvas'
import { VersionHistoryPanel } from '@/history'
import { Inspector } from '@/inspector/Inspector'
import { LibraryView } from '@/library/LibraryView'
import { RunPanel } from '@/run/RunPanel'
import { SettingsView } from '@/settings/SettingsView'
import { subscribeToRunEvents } from '@/store/run-store'
import { useUiStore } from '@/store/ui-store'
import { useWorkflowStore } from '@/store/workflow-store'
import { Sidebar } from './Sidebar'
import { Toasts } from './Toasts'
import { TopBar } from './TopBar'
import { useShortcuts } from './useShortcuts'
import { Welcome } from './Welcome'

export function App() {
  const { view, rightPanel } = useUiStore()
  const workflow = useWorkflowStore((s) => s.workflow)
  useShortcuts()
  useEffect(() => subscribeToRunEvents(), [])
  useEffect(() => {
    void useWorkflowStore.getState().restoreLast()
  }, [])
  useEffect(() => {
    document.title = workflow ? `${workflow.name} · Flowboard` : 'Flowboard'
  }, [workflow?.name, workflow])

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
                  {workflow ? (
                    <>
                      <Canvas />
                      <RunPanel />
                    </>
                  ) : (
                    <Welcome />
                  )}
                </div>
                {rightPanel !== 'none' && (workflow || rightPanel === 'builder') && (
                  <aside className="w-80 shrink-0 overflow-y-auto border-l border-border bg-panel">
                    {rightPanel === 'builder' ? (
                      <BuilderPanel />
                    ) : rightPanel === 'history' ? (
                      <VersionHistoryPanel
                        onClose={() => useUiStore.getState().setRightPanel('inspector')}
                      />
                    ) : (
                      <Inspector />
                    )}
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
      <Toasts />
    </ReactFlowProvider>
  )
}
