import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Mount points for components other workstreams export. When the run screens
 * land `RunControls`, integration swaps this placeholder for it.
 */
export function RunControlsSlot() {
  return (
    <Button
      variant="primary"
      className="no-drag"
      disabled
      title="Running arrives with the run engine"
    >
      <Play size={13} /> Run
    </Button>
  )
}
