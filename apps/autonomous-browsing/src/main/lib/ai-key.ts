import fs from 'node:fs'
import path from 'node:path'
import type { AiKeySource, AiKeyStatus } from '../../shared/types'

export const NO_KEY_MESSAGE = 'No AI key is set. Add your AI Gateway key in Settings, then try again.'
export const MAX_KEY_CHARS = 512

const KEY_SHAPE = /^[\x21-\x7e]+$/

export interface ResolvedKey {
  key: string | null
  source: AiKeySource
}

interface KeyInputs {
  packaged: boolean
  environment: string | undefined
  stored: string | null
}

// A packaged build never reads the environment: the only key it may use is the one
// the owner saved in Settings, so an installer can never carry one again.
export function resolveApiKey({ packaged, environment, stored }: KeyInputs): ResolvedKey {
  const fromEnvironment = environment?.trim() ?? ''
  if (!packaged && fromEnvironment !== '') return { key: fromEnvironment, source: 'environment' }

  const fromStore = stored?.trim() ?? ''
  if (fromStore !== '') return { key: fromStore, source: 'stored' }

  return { key: null, source: 'none' }
}

// The messages never quote the value: an error string can reach a log or the screen.
export function checkKey(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('The key must be text.')
  const key = raw.trim()
  if (key === '') throw new Error('Paste your AI Gateway key first.')
  if (key.length > MAX_KEY_CHARS) throw new Error(`That is longer than any AI Gateway key (${MAX_KEY_CHARS} characters at most).`)
  if (!KEY_SHAPE.test(key)) throw new Error('A key has no spaces or line breaks. Copy it again and paste only the key.')
  return key
}

export interface KeyCipher {
  canEncrypt(): boolean
  encrypt(plain: string): Buffer
  decrypt(sealed: Buffer): string
}

export class AiKeyStore {
  private cached: string | null = null

  constructor(
    private readonly file: string,
    private readonly cipher: KeyCipher
  ) {}

  canSave(): boolean {
    return this.cipher.canEncrypt()
  }

  saved(): boolean {
    return fs.existsSync(this.file)
  }

  // Only a key that unsealed is remembered: a refused Keychain prompt may be allowed next time.
  read(): string | null {
    if (this.cached === null) this.cached = this.unseal()
    return this.cached
  }

  save(raw: unknown): void {
    const key = checkKey(raw)
    if (!this.cipher.canEncrypt()) {
      throw new Error('This computer cannot lock the key away, so it was not saved. Nothing was written.')
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const partial = `${this.file}.partial`
    const descriptor = fs.openSync(partial, 'w', 0o600)
    try {
      fs.writeSync(descriptor, this.cipher.encrypt(key))
      fs.fsyncSync(descriptor)
    } finally {
      fs.closeSync(descriptor)
    }
    fs.renameSync(partial, this.file)
    this.cached = key
  }

  remove(): void {
    fs.rmSync(this.file, { force: true })
    this.cached = null
  }

  private unseal(): string | null {
    if (!this.saved() || !this.cipher.canEncrypt()) return null
    try {
      const key = this.cipher.decrypt(fs.readFileSync(this.file))
      return key.trim() === '' ? null : key
    } catch {
      return null
    }
  }
}

export function keyStatus(store: AiKeyStore, resolved: ResolvedKey): AiKeyStatus {
  const saved = store.saved()
  return {
    source: resolved.source,
    saved,
    unreadable: saved && store.read() === null,
    canSave: store.canSave()
  }
}
