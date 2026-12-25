import { Bot, FileOutput, Play, StickyNote, UserRound, Wrench, type LucideIcon } from 'lucide-react'
import type { NodeKind } from '@shared/types'
import { cn } from '@/lib/utils'
import { CANVAS_KIND_META } from '../kinds'

export const KIND_ICON: Record<NodeKind, LucideIcon> = {
  trigger: Play,
  agent: Bot,
  human: UserRound,
  tool: Wrench,
  output: FileOutput,
  note: StickyNote
}

/** Coloured square with the kind's icon, Figma-layer style. */
export function KindIcon({
  kind,
  size = 22,
  className
}: {
  kind: NodeKind
  size?: number
  className?: string
}) {
  const Icon = KIND_ICON[kind]
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-md text-white', className)}
      style={{ width: size, height: size, background: CANVAS_KIND_META[kind].color }}
    >
      <Icon size={Math.round(size * 0.6)} strokeWidth={2.2} />
    </span>
  )
}
