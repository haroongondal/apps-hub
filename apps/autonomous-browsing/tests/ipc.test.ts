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
const { RoutineNameConflictError } = await import('../src/main/db/user-routines')

const READ_ONLY = {
  id: 'r1',
  name: 'Read the page',
  description: null,
  revision: 1,
  definition: { steps: [{ kind: 'navigate', url: 'https://example.com/{{q}}' }], params: { q: { required: true } } }
}

let ROUTINE: unknown = READ_ONLY
const CLICKS = {
  ...READ_ONLY,
  definition: { steps: [...READ_ONLY.definition.steps, { kind: 'click', selector: '#buy' }], params: READ_ONLY.definition.params }
}

const trusted = { id: 'window' }
const enqueue = vi.fn(() => Promise.resolve(undefined))
const runRoutine = vi.fn((..._args: unknown[]) => Promise.resolve({ runId: 'x', extracted: {}, artifacts: [], repairs: [] }))
const saveSchedule = vi.fn((input: unknown) => input)
const setEnabled = vi.fn((id: string, enabled: boolean) => ({ id, enabled }))
const saveRoutine = vi.fn((input: { name: string }): unknown => {
  throw new RoutineNameConflictError(input.name)
})
let runner: { runScheduled(schedule: never): Promise<unknown> }

beforeEach(() => {
  handlers.clear()
  enqueue.mockClear()
  runRoutine.mockClear()
  saveSchedule.mockClear()
  setEnabled.mockClear()
  ROUTINE = READ_ONLY
  trustSender(trusted as never)
  runner = registerIpcHandlers({
    system: { get: () => ROUTINE },
    user: { get: () => ROUTINE, save: saveRoutine },
    automation: { runRoutine },
    schedules: {
      save: saveSchedule,
      get: () => ({ id: 's1', routineKind: 'user', routineId: 'r1', params: { q: 'cats' } }),
      setEnabled
    },
    timeZone: () => 'UTC',
    runs: {
      get: () => ({ source: 'routine', routineId: 'r1', routineKind: 'user', params: { q: 'cats' }, routineName: 'find cats', recordedSteps: [{ kind: 'navigate', url: 'https://example.com' }] })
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

describe('the schedule gate at the edge of the main process', () => {
  const schedule = { routineKind: 'user', routineId: 'r1', rule: { every: 'hour', minute: 5 }, params: { q: 'cats' } }

  it('saves a schedule for an automation that only reads', () => {
    call(IpcChannels.schedulesSave, trusted, schedule)
    expect(saveSchedule).toHaveBeenCalledTimes(1)
  })

  it('refuses to save or turn on a schedule for an automation that clicks', () => {
    ROUTINE = CLICKS
    expect(() => call(IpcChannels.schedulesSave, trusted, schedule)).toThrow(/Step 2 is a "click" step/)
    expect(() => call(IpcChannels.schedulesSetEnabled, trusted, { id: 's1', enabled: true })).toThrow(/click/)
    expect(saveSchedule).not.toHaveBeenCalled()
    expect(setEnabled).not.toHaveBeenCalled()
  })

  it('still lets the owner turn such a schedule off', () => {
    ROUTINE = CLICKS
    call(IpcChannels.schedulesSetEnabled, trusted, { id: 's1', enabled: false })
    expect(setEnabled).toHaveBeenCalledWith('s1', false)
  })

  it('refuses a schedule that is missing a value the automation needs', () => {
    expect(() => call(IpcChannels.schedulesSave, trusted, { ...schedule, params: {} })).toThrow(/needs a value for q/)
  })

  it('runs a scheduled automation unattended, so it never repairs or waits', async () => {
    await runner.runScheduled({ routineKind: 'user', routineId: 'r1', params: { q: 'cats' } } as never)
    expect(runRoutine).toHaveBeenCalledTimes(1)
    expect(runRoutine.mock.calls[0]?.[4]).toEqual({ unattended: true })
  })

  it('refuses at run start when the automation changed to click after it was scheduled', async () => {
    ROUTINE = CLICKS
    expect(() => runner.runScheduled({ routineKind: 'user', routineId: 'r1', params: { q: 'cats' } } as never)).toThrow(/click/)
    expect(runRoutine).not.toHaveBeenCalled()
  })
})

describe('saving a chat run as an automation', () => {
  it('says how to fix a name that is taken, since this screen has no way to replace', () => {
    expect(() => call(IpcChannels.automationChatSave, trusted, { runId: 'x', name: 'Daily prices' })).toThrow(
      'An automation called "Daily prices" already exists. Pick another name.'
    )
  })
})
