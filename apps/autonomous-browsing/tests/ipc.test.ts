import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {},
  shell: { showItemInFolder: () => {} }
}))

const { registerIpcHandlers, trustSender } = await import('../src/main/ipc')
const { IpcChannels } = await import('../src/shared/ipc')

const ROUTINE = {
  id: 'r1',
  name: 'Read the page',
  description: null,
  revision: 1,
  definition: { steps: [{ kind: 'navigate', url: 'https://example.com/{{q}}' }], params: { q: { required: true } } }
}

const trusted = { id: 'window' }
const enqueue = vi.fn(() => Promise.resolve(undefined))

beforeEach(() => {
  handlers.clear()
  enqueue.mockClear()
  trustSender(trusted as never)
  registerIpcHandlers({
    system: { get: () => ROUTINE },
    user: { get: () => ROUTINE },
    runs: {
      get: () => ({ source: 'routine', routineId: 'r1', routineKind: 'user', params: { q: 'cats' } })
    },
    queue: { enqueue },
    broadcast: () => {}
  } as never)
})

function call(channel: string, sender: unknown, ...args: unknown[]): unknown {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`no handler for ${channel}`)
  return handler({ sender }, ...args)
}

describe('who may call the main process', () => {
  it('refuses a sender that is not one of the app windows', () => {
    expect(() => call(IpcChannels.automationRun, { id: 'other' }, { kind: 'user', id: 'r1' })).toThrow(/untrusted sender/)
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('the values a run is given', () => {
  const notText: unknown[] = [5, true, null, { toString: 'x' }, ['evil.example']]

  it('refuses a run whose params are not all text', () => {
    for (const value of notText) {
      for (const channel of [IpcChannels.automationRun, IpcChannels.automationDryRun]) {
        expect(() => call(channel, trusted, { kind: 'user', id: 'r1', params: { q: value } })).toThrow(/must be text/)
      }
    }
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('refuses a re-run whose new params are not all text', async () => {
    for (const value of notText) {
      await expect(
        Promise.resolve().then(() => call(IpcChannels.runsRerun, trusted, { runId: 'run1', params: { q: value } }))
      ).rejects.toThrow(/must be text/)
    }
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('takes text params as they are', async () => {
    await call(IpcChannels.automationRun, trusted, { kind: 'user', id: 'r1', params: { q: 'cats' } })
    await call(IpcChannels.runsRerun, trusted, { runId: 'run1', params: { q: 'dogs' } })
    expect(enqueue).toHaveBeenCalledTimes(2)
  })
})
