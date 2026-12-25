import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-accent',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-white hover:brightness-110',
        secondary: 'bg-panel-2 text-fg hover:brightness-110',
        ghost: 'text-fg-2 hover:bg-panel-2 hover:text-fg',
        danger: 'bg-err text-white hover:brightness-110',
        ai: 'bg-ai text-white hover:brightness-110'
      },
      size: { sm: 'h-6 px-2 text-[11px]', md: 'h-7 px-3 text-xs', icon: 'h-7 w-7' }
    },
    defaultVariants: { variant: 'secondary', size: 'md' }
  }
)

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
