import type { AppApi } from '@shared/types'

/** The typed bridge to main. Import this instead of touching window.api directly (easy to mock in tests). */
export const api: AppApi = window.api
