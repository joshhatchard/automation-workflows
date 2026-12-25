import { useEffect } from 'react'
import { useWorkflowStore } from '@/store/workflow-store'

/** App-level shortcuts. Canvas-level ones (delete, copy, undo) belong to the canvas. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void useWorkflowStore.getState().save()
      }
    }
    window.addEventListener('keydown', onKey)
    const flush = (): void => void useWorkflowStore.getState().save()
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', flush)
    }
  }, [])
}
