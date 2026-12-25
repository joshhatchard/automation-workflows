import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { safeStorage } from 'electron'
import type { SecretBox } from './create-services'

/** API key kept encrypted with the OS keychain via safeStorage. Never sent to the renderer. */
export function safeStorageSecret(file: string): SecretBox {
  return {
    async get() {
      try {
        const buf = await readFile(file)
        return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : null
      } catch {
        return null
      }
    },
    async set(v) {
      if (!v) return rm(file, { force: true })
      if (!safeStorage.isEncryptionAvailable())
        throw new Error('This computer has no secure storage for keys.')
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, safeStorage.encryptString(v))
    }
  }
}
