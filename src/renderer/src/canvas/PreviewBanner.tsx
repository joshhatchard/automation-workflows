import { Sparkles } from 'lucide-react'
import { useBuilderStore, type Proposal } from '@/builder'
import { Button } from '@/components/ui/button'
import { previewSummary } from './preview'

/** Top-centre bar while the canvas shows an AI change that hasn't been applied yet. */
export function PreviewBanner({ proposal }: { proposal: Proposal }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
      <div
        role="status"
        className="pointer-events-auto flex items-center gap-2 rounded-xl border border-ai/50 bg-panel py-1.5 pl-3 pr-1.5 shadow-lg"
      >
        <Sparkles size={14} className="text-ai" />
        <span className="text-[12px] text-fg">
          Preview of the AI&rsquo;s change: {previewSummary(proposal)}
        </span>
        <Button size="sm" variant="ghost" onClick={() => useBuilderStore.getState().discard()}>
          Discard
        </Button>
        <Button size="sm" variant="ai" onClick={() => useBuilderStore.getState().apply()}>
          Apply
        </Button>
      </div>
    </div>
  )
}
