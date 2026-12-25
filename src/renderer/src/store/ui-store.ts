import { create } from 'zustand'

export type MainView = 'canvas' | 'library' | 'skills' | 'tools' | 'settings'
export type RightPanel = 'inspector' | 'builder' | 'history' | 'none'
export type Theme = 'dark' | 'light'

/** What the Library should show when another screen sends the user there. */
export interface LibraryFocus {
  workflowId?: string
  runId?: string
}

interface UiState {
  view: MainView
  rightPanel: RightPanel
  theme: Theme
  /** Set by `openLibrary`; the Library applies it as its filter, then clears it. */
  libraryFocus: LibraryFocus | null
  setView(v: MainView): void
  /** Show the Library filtered to a workflow and/or run (e.g. from a run summary). */
  openLibrary(focus?: LibraryFocus): void
  clearLibraryFocus(): void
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
  libraryFocus: null,
  setView: (view) => set({ view }),
  openLibrary: (focus) => set({ view: 'library', libraryFocus: focus ?? null }),
  clearLibraryFocus: () => set({ libraryFocus: null }),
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
