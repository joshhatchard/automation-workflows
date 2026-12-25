import { create } from 'zustand'

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error' | 'success'
}

interface ToastState {
  toasts: Toast[]
  show(message: string, tone?: Toast['tone']): void
  dismiss(id: number): void
}

let next = 1

/** App-wide toasts. Any feature may call `toast(...)`. */
export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  show(message, tone = 'info') {
    const id = next++
    set({ toasts: [...get().toasts, { id, message, tone }] })
    setTimeout(() => get().dismiss(id), tone === 'error' ? 7000 : 3500)
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  }
}))

export const toast = (message: string, tone?: Toast['tone']): void =>
  useToastStore.getState().show(message, tone)
