import type { AppApi } from '../shared/types'

declare global {
  interface Window {
    api: AppApi
    platform: NodeJS.Platform | string
    /** Full path of a picked or dropped file ('' when it has none, e.g. made in memory). */
    files: { pathFor(file: File): string }
  }
}

export {}
