import { create } from 'zustand'

export type MainView = 'canvas' | 'library' | 'skills' | 'tools' | 'settings'
export type RightPanel = 'inspector' | 'builder' | 'none'
export type Theme = 'dark' | 'light'

interface UiState {
  view: MainView
  rightPanel: RightPanel
  theme: Theme
  setView(v: MainView): void
  setRightPanel(p: RightPanel): void
  toggleTheme(): void
}

const initialTheme = (localStorage.getItem('theme') as Theme | null) ?? 'dark'
document.documentElement.classList.toggle('light', initialTheme === 'light')
document.documentElement.classList.toggle('dark', initialTheme === 'dark')
document.documentElement.dataset.theme = initialTheme

export const useUiStore = create<UiState>((set, get) => ({
  view: 'canvas',
  rightPanel: 'inspector',
  theme: initialTheme,
  setView: (view) => set({ view }),
  setRightPanel: (rightPanel) => set({ rightPanel }),
  toggleTheme: () => {
    const theme: Theme = get().theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('theme', theme)
    document.documentElement.classList.toggle('light', theme === 'light')
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.dataset.theme = theme
    set({ theme })
  }
}))
