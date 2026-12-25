import type { KeyValueStore } from '../services'
import { readJson, writeJson } from './json-file'

export class JsonSettingsStore<T extends object> implements KeyValueStore<T> {
  constructor(
    private readonly file: string,
    private readonly defaults: T
  ) {}
  async get(): Promise<T> {
    return { ...this.defaults, ...((await readJson<Partial<T>>(this.file)) ?? {}) }
  }
  async set(patch: Partial<T>): Promise<T> {
    const next = { ...(await this.get()), ...patch }
    await writeJson(this.file, next)
    return next
  }
}
