import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Scheduler, type ScheduledRoutine, type SchedulerDeps } from '../src/main/scheduler'
import { NeedsYouError, RunCancelledError, UnattendedHoldError } from '../src/main/automation/session'
import { EntryCancelledError } from '../src/main/automation/run-queue'
import {
  MISSED_AFTER_MS,
  ScheduleRefusedError,
  UNATTENDED_HOLD_LIMIT_MS,
  type Schedule,
  type ScheduleOutcome
} from '../src/shared/schedule'

const NINE = Date.UTC(2026, 5, 10, 9, 0)

function schedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: 's1',
    routineKind: 'system',
    routineId: 'sys.web-health-check',
    rule: { every: 'day', hour: 9, minute: 0 },
    timeZone: 'UTC',
    params: { url: 'https://status.example' },
    enabled: true,
    nextDueAt: NINE,
    lastOutcome: null,
    lastNote: null,
    lastAt: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

const HEALTH_CHECK: ScheduledRoutine = {
  name: 'Web Health Check',
  definition: {
    params: { url: { required: true } },
    steps: [{ kind: 'navigate', url: '{{url}}' }, { kind: 'wait', ms: 10 }, { kind: 'screenshot' }]
  }
}

interface Harness {
  scheduler: Scheduler
  control: EventEmitter & { abandon: ReturnType<typeof vi.fn> }
  outcomes: Array<{ outcome: ScheduleOutcome | 'turned-off'; note: string }>
  advanced: number[]
  notices: Array<{ title: string; body: string }>
  enqueue: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.fn>
  clock: { now: number }
}

function harness(
  rows: Schedule[],
  options: {
    routine?: ScheduledRoutine | null | (() => ScheduledRoutine | null)
    start?: () => Promise<unknown>
    enqueue?: (schedule: Schedule, job: () => Promise<unknown>) => Promise<unknown>
  } = {}
): Harness {
  const outcomes: Harness['outcomes'] = []
  const advanced: number[] = []
  const notices: Harness['notices'] = []
  const clock = { now: NINE + 10_000 }
  const control = Object.assign(new EventEmitter(), { abandon: vi.fn() })
  const start = vi.fn(options.start ?? (() => Promise.resolve({})))
  const enqueue = vi.fn(options.enqueue ?? ((_schedule: Schedule, job: () => Promise<unknown>) => job()))
  const chosen = options.routine === undefined ? HEALTH_CHECK : options.routine
  const routine = typeof chosen === 'function' ? chosen : () => chosen

  const deps: SchedulerDeps = {
    schedules: {
      enabled: () => rows.filter((row) => row.enabled),
      advance: (id, nextDueAt) => {
        advanced.push(nextDueAt)
        const row = rows.find((candidate) => candidate.id === id)
        if (row) row.nextDueAt = nextDueAt
      },
      recordOutcome: (_id, outcome, note) => outcomes.push({ outcome, note }),
      turnOff: (id, note) => {
        outcomes.push({ outcome: 'turned-off', note })
        const row = rows.find((candidate) => candidate.id === id)
        if (row) row.enabled = false
      }
    },
    routine,
    enqueue,
    start,
    control,
    notify: (title, body) => notices.push({ title, body }),
    changed: () => {},
    now: () => clock.now
  }
  return { scheduler: new Scheduler(deps), control, outcomes, advanced, notices, enqueue, start, clock }
}

async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('Scheduler', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('runs a due schedule once, moves it to the next day, and stays quiet when it worked', async () => {
    const h = harness([schedule()])
    h.scheduler.tick()
    await settled()
    h.scheduler.tick()
    await settled()

    expect(h.start).toHaveBeenCalledTimes(1)
    expect(h.advanced).toEqual([NINE + 24 * 3_600_000])
    expect(h.outcomes).toEqual([{ outcome: 'done', note: 'Finished' }])
    expect(h.notices).toEqual([])
  })

  it('skips a time it found too late, records why, and does not notify', async () => {
    const h = harness([schedule()])
    h.clock.now = NINE + MISSED_AFTER_MS + 1
    h.scheduler.tick()
    await settled()

    expect(h.start).not.toHaveBeenCalled()
    expect(h.outcomes[0]?.outcome).toBe('skipped')
    expect(h.notices).toEqual([])
  })

  it('turns the schedule off, and says so, when the automation now changes pages', async () => {
    const clicks: ScheduledRoutine = {
      name: 'Health check',
      definition: { steps: [{ kind: 'navigate', url: 'https://a.example' }, { kind: 'click', selector: '#x' }] }
    }
    const h = harness([schedule()], { routine: clicks })
    h.scheduler.tick()
    await settled()

    expect(h.start).not.toHaveBeenCalled()
    expect(h.outcomes[0]?.outcome).toBe('turned-off')
    expect(h.notices).toEqual([
      {
        title: 'Health check',
        body: 'Its schedule is off because the automation now has a step that can change things on a page.'
      }
    ])
  })

  it('refuses a run whose automation was edited to change pages while it waited in the queue', async () => {
    let current: ScheduledRoutine = HEALTH_CHECK
    let release: () => void = () => {}
    const h = harness([schedule()], {
      routine: () => current,
      enqueue: (_schedule, job) => new Promise((resolve, reject) => (release = () => job().then(resolve, reject)))
    })
    h.scheduler.tick()
    current = {
      name: 'Web Health Check',
      definition: { ...HEALTH_CHECK.definition, steps: [...HEALTH_CHECK.definition.steps, { kind: 'click', selector: '#buy' }] }
    }
    release()
    await settled()

    expect(h.start).not.toHaveBeenCalled()
    expect(h.outcomes).toEqual([
      { outcome: 'turned-off', note: 'Turned off: the automation now has a step that can change things on a page' }
    ])
    expect(h.notices).toHaveLength(1)
  })

  it('turns the schedule off when the run itself finds the automation now changes pages', async () => {
    const h = harness([schedule()], { start: () => Promise.reject(new ScheduleRefusedError('Step 4 is a "click" step')) })
    h.scheduler.tick()
    await settled()

    expect(h.outcomes[0]?.outcome).toBe('turned-off')
  })

  it('turns the schedule off when the automation is gone or needs a value it does not have', async () => {
    const gone = harness([schedule()], { routine: null })
    gone.scheduler.tick()
    expect(gone.outcomes[0]?.note).toMatch(/the automation is gone/)

    const blank = harness([schedule({ params: {} })])
    blank.scheduler.tick()
    expect(blank.outcomes[0]?.note).toMatch(/needs a value/)
    expect(blank.start).not.toHaveBeenCalled()
  })

  it('notifies with the step number, never the error text, when a step needs you', async () => {
    const h = harness([schedule()], {
      start: () => Promise.reject(new NeedsYouError(1, 'the balance read "PKR 12,345"'))
    })
    h.scheduler.tick()
    await settled()

    expect(h.outcomes[0]?.outcome).toBe('needs-you')
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0]?.title).toBe('Web Health Check')
    expect(h.notices[0]?.body).toBe('Step 2 needs you, so the scheduled run stopped. Open Autonomous Browsing to see it.')
    expect(JSON.stringify(h.notices)).not.toMatch(/12,345/)
  })

  it('notifies a plain failure without its message', async () => {
    const h = harness([schedule()], { start: () => Promise.reject(new Error('secret page text')) })
    h.scheduler.tick()
    await settled()

    expect(h.outcomes[0]?.outcome).toBe('failed')
    expect(h.notices[0]?.body).toBe('The scheduled run failed. Open Autonomous Browsing to see it.')
  })

  it('stays quiet when the owner stops the run or cancels it in the queue', async () => {
    for (const error of [new RunCancelledError(), new EntryCancelledError('this entry was cancelled before it started')]) {
      const h = harness([schedule()], { start: () => Promise.reject(error) })
      h.scheduler.tick()
      await settled()
      expect(h.outcomes).toEqual([{ outcome: 'stopped', note: 'Stopped by you' }])
      expect(h.notices).toEqual([])
    }
  })

  it('skips the next time while the last run of the same schedule is still going', async () => {
    let finish: () => void = () => {}
    const h = harness([schedule({ rule: { every: 'hour', minute: 0 } })], {
      start: () => new Promise<void>((resolve) => (finish = resolve))
    })
    h.scheduler.tick()
    h.clock.now += 3_600_000
    h.scheduler.tick()

    expect(h.start).toHaveBeenCalledTimes(1)
    expect(h.outcomes).toEqual([{ outcome: 'skipped', note: 'Skipped: the last run had not finished' }])
    finish()
    await settled()
    expect(h.outcomes.at(-1)?.outcome).toBe('done')
  })

  it('stops a scheduled run that waits on a hold longer than the limit, and files it as needing you', async () => {
    let fail: (error: Error) => void = () => {}
    const h = harness([schedule()], { start: () => new Promise((_resolve, reject) => (fail = reject)) })
    h.control.abandon.mockImplementation((error: Error) => fail(error))
    h.scheduler.tick()
    h.control.emit('paused', 'a password field is on the page', true, null)

    vi.advanceTimersByTime(UNATTENDED_HOLD_LIMIT_MS - 1)
    expect(h.control.abandon).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(h.control.abandon).toHaveBeenCalledTimes(1)
    expect(h.control.abandon.mock.calls[0]?.[0]).toBeInstanceOf(UnattendedHoldError)

    await settled()
    expect(h.outcomes[0]?.outcome).toBe('needs-you')
    expect(h.notices[0]?.body).toMatch(/waited 10 minutes for you, then stopped/)
  })

  it('forgets the hold timer once the owner resumes', () => {
    const h = harness([schedule()], { start: () => new Promise(() => {}) })
    h.scheduler.tick()
    h.control.emit('paused', 'held', false, null)
    vi.advanceTimersByTime(UNATTENDED_HOLD_LIMIT_MS / 2)
    h.control.emit('resumed')
    vi.advanceTimersByTime(UNATTENDED_HOLD_LIMIT_MS)

    expect(h.control.abandon).not.toHaveBeenCalled()
  })

  it('never times a hold on a run it did not start', () => {
    const h = harness([schedule({ nextDueAt: NINE + 3_600_000 })])
    h.scheduler.tick()
    h.control.emit('paused', 'the owner paused their own run', false, null)
    vi.advanceTimersByTime(UNATTENDED_HOLD_LIMIT_MS * 2)

    expect(h.start).not.toHaveBeenCalled()
    expect(h.control.abandon).not.toHaveBeenCalled()
  })

  it('records and notifies nothing after it is stopped, so a quit does not raise a notice', async () => {
    let fail: (error: Error) => void = () => {}
    const h = harness([schedule()], { start: () => new Promise((_resolve, reject) => (fail = reject)) })
    h.scheduler.tick()
    h.scheduler.stop()
    fail(new Error('the app closed before this entry started'))
    await settled()

    expect(h.outcomes).toEqual([])
    expect(h.notices).toEqual([])
  })
})
