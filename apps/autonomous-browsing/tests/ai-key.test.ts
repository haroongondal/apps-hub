import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AiKeyStore,
  MAX_KEY_CHARS,
  NO_KEY_MESSAGE,
  checkKey,
  keyStatus,
  resolveApiKey,
  type KeyCipher
} from '../src/main/lib/ai-key'
import { ClaudeAutomationClient } from '../src/main/automation/claude-client'
import { aiKeyLine, saveLabel } from '../src/renderer/src/lib/ai-key-view'
import type { AiKeyStatus } from '../src/shared/types'

const KEY = 'vck_live_0123456789abcdef'

// Reverses the bytes so a test can tell a sealed file from the plain key.
function fakeCipher(over: Partial<KeyCipher> = {}): KeyCipher {
  return {
    canEncrypt: () => true,
    encrypt: (plain) => Buffer.from([...Buffer.from(plain, 'utf8')].reverse()),
    decrypt: (sealed) => Buffer.from([...sealed].reverse()).toString('utf8'),
    ...over
  }
}

describe('which key a run uses', () => {
  it('uses the environment in a development build, as before', () => {
    expect(resolveApiKey({ packaged: false, environment: KEY, stored: null })).toEqual({
      key: KEY,
      source: 'environment'
    })
  })

  it('prefers the environment over a saved key in a development build', () => {
    expect(resolveApiKey({ packaged: false, environment: KEY, stored: 'saved-key' }).source).toBe('environment')
  })

  it('falls back to the saved key in a development build with no environment key', () => {
    expect(resolveApiKey({ packaged: false, environment: '  ', stored: 'saved-key' })).toEqual({
      key: 'saved-key',
      source: 'stored'
    })
  })

  it('never reads the environment in a packaged build', () => {
    expect(resolveApiKey({ packaged: true, environment: KEY, stored: null })).toEqual({ key: null, source: 'none' })
  })

  it('uses only the saved key in a packaged build', () => {
    expect(resolveApiKey({ packaged: true, environment: KEY, stored: 'saved-key' })).toEqual({
      key: 'saved-key',
      source: 'stored'
    })
  })

  it('reports none when nothing is set anywhere', () => {
    expect(resolveApiKey({ packaged: false, environment: undefined, stored: null })).toEqual({
      key: null,
      source: 'none'
    })
  })
})

describe('checking a pasted key', () => {
  it('trims the whitespace a paste carries', () => {
    expect(checkKey(`  ${KEY}\n`)).toBe(KEY)
  })

  it('refuses empty, overlong, spaced and non-text input without quoting it', () => {
    const spaced = 'secret part another'
    const attempts: unknown[] = ['', '   ', 'x'.repeat(MAX_KEY_CHARS + 1), spaced, 42, null]
    for (const attempt of attempts) {
      let message = ''
      try {
        checkKey(attempt)
      } catch (error) {
        message = (error as Error).message
      }
      expect(message).not.toBe('')
      expect(message).not.toContain('secret part')
    }
  })
})

describe('the saved key', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-key-'))
    file = path.join(dir, 'nested', 'ai-key.bin')
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('is sealed on disk, never written as plain text', () => {
    new AiKeyStore(file, fakeCipher()).save(KEY)
    const onDisk = fs.readFileSync(file)
    expect(onDisk.toString('utf8')).not.toContain(KEY)
    expect(fs.existsSync(`${file}.partial`)).toBe(false)
  })

  it('reads back in a later session', () => {
    new AiKeyStore(file, fakeCipher()).save(KEY)
    expect(new AiKeyStore(file, fakeCipher()).read()).toBe(KEY)
  })

  it('is replaced by a second save', () => {
    const store = new AiKeyStore(file, fakeCipher())
    store.save(KEY)
    store.save('vck_live_new')
    expect(new AiKeyStore(file, fakeCipher()).read()).toBe('vck_live_new')
  })

  it('is gone after remove, for this session and the next', () => {
    const store = new AiKeyStore(file, fakeCipher())
    store.save(KEY)
    store.remove()
    expect(store.read()).toBeNull()
    expect(store.saved()).toBe(false)
    expect(new AiKeyStore(file, fakeCipher()).read()).toBeNull()
  })

  it('refuses to save, and writes nothing, when the computer cannot encrypt', () => {
    const store = new AiKeyStore(file, fakeCipher({ canEncrypt: () => false }))
    expect(() => store.save(KEY)).toThrow(/cannot lock the key away/)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('reads as no key when the file can no longer be unlocked', () => {
    new AiKeyStore(file, fakeCipher()).save(KEY)
    const broken = new AiKeyStore(
      file,
      fakeCipher({
        decrypt: () => {
          throw new Error('keychain refused')
        }
      })
    )
    expect(broken.read()).toBeNull()
    expect(keyStatus(broken, { key: null, source: 'none' })).toEqual({
      source: 'none',
      saved: true,
      unreadable: true,
      canSave: true
    })
  })

  it('tries again after a refused unlock, so allowing the Keychain prompt later works', () => {
    new AiKeyStore(file, fakeCipher()).save(KEY)
    let refuse = true
    const store = new AiKeyStore(
      file,
      fakeCipher({
        decrypt: (sealed) => {
          if (refuse) throw new Error('the owner denied the prompt')
          return Buffer.from([...sealed].reverse()).toString('utf8')
        }
      })
    )
    expect(store.read()).toBeNull()
    refuse = false
    expect(store.read()).toBe(KEY)
  })

  it('tells the window only that a key exists, never the key', () => {
    const store = new AiKeyStore(file, fakeCipher())
    store.save(KEY)
    const status = keyStatus(store, { key: KEY, source: 'stored' })
    expect(status).toEqual({ source: 'stored', saved: true, unreadable: false, canSave: true })
    expect(JSON.stringify(status)).not.toContain(KEY)
  })
})

describe('a model call with no key', () => {
  it('fails with a plain message that points to Settings', async () => {
    const client = new ClaudeAutomationClient(() => null)
    await expect(client.nextAction([])).rejects.toThrow(NO_KEY_MESSAGE)
    expect(NO_KEY_MESSAGE).toMatch(/Settings/)
  })
})

describe('the Settings copy', () => {
  const base: AiKeyStatus = { source: 'none', saved: false, unreadable: false, canSave: true }

  it('says what still works when no key is saved', () => {
    expect(aiKeyLine(base)).toMatch(/Automations that need no model still run/)
    expect(saveLabel(base)).toBe('Save key')
  })

  it('offers to replace a saved key', () => {
    const saved: AiKeyStatus = { ...base, source: 'stored', saved: true }
    expect(aiKeyLine(saved)).toMatch(/A key is saved/)
    expect(saveLabel(saved)).toBe('Replace key')
  })

  it('names a key that can no longer be unlocked', () => {
    expect(aiKeyLine({ ...base, saved: true, unreadable: true })).toMatch(/can no longer unlock it/)
  })

  it('says when this computer cannot save a key at all', () => {
    expect(aiKeyLine({ ...base, canSave: false })).toMatch(/cannot lock a key away/)
  })
})

describe('the installer', () => {
  const config = fs.readFileSync(path.join(__dirname, '..', 'electron-builder.yml'), 'utf8')

  it('no longer carries a .env file', () => {
    expect(config).not.toMatch(/\.env/)
  })

  it('still ships the system routines', () => {
    expect(config).toMatch(/- from: updates\n\s+to: updates/)
  })
})
