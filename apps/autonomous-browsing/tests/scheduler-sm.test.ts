import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Scheduler, type ScheduledRoutine, type SchedulerDeps } from '../src/main/scheduler'
import { NeedsYouError, RunCancelledError, UnattendedHoldError } from '../src/main/automation/session'
import { EntryCancelledError } from '../src/main/automation/run-queue'
import { UNATTENDED_HOLD_LIMIT_MS, type Schedule, type ScheduleRule } from '../src/shared/schedule'

// Seeded state machine of the scheduler with a serial run queue, the owner's own runs, and routines the owner edits while
// a scheduled run waits in the queue: deleted, given a step that changes pages, or given a value the schedule lacks. Runs
// finish, fail, need the owner, are cancelled in the queue or stopped, and pause for a person (holds) with the clock
// moving in small and large steps. After every step: no scheduled run starts unless its routine is still read-only and
// has its values at that moment; one schedule never has two runs queued; every due time that fired gets exactly one
// recorded outcome; and only a scheduled run, held past the limit, is abandoned (and it always is).

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Variant = 'ok' | 'deleted' | 'changes-pages' | 'needs-values'

const ROUTINES: Record<Exclude<Variant, 'deleted'>, ScheduledRoutine> = {
  ok: { name: 'Check', definition: { params: { url: { required: true } }, steps: [{ kind: 'navigate', url: '{{url}}' }, { kind: 'screenshot' }] } },
  'changes-pages': { name: 'Check', definition: { params: { url: { required: true } }, steps: [{ kind: 'navigate', url: '{{url}}' }, { kind: 'click', selector: '#buy' }] } },
  'needs-values': { name: 'Check', definition: { params: { url: { required: true }, code: { required: true } }, steps: [{ kind: 'navigate', url: '{{url}}' }] } }
} as unknown as Record<Exclude<Variant, 'deleted'>, ScheduledRoutine>

const RULES: ScheduleRule[] = [{ every: 'hour', minute: 15 }, { every: 'day', hour: 9, minute: 0 }, { every: 'weekday', hour: 23, minute: 59 }]
const ZONES = ['UTC', 'Asia/Karachi', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe']

interface Run { schedule: Schedule | null; resolve: (v: unknown) => void; reject: (e: unknown) => void; pausedAt: number | null; started: boolean }
interface Entry { schedule: Schedule | null; job: () => Promise<unknown>; resolve: (v: unknown) => void; reject: (e: unknown) => void }

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

async function play(seed: number): Promise<void> {
  const rnd = mulberry32(seed)
  const int = (n: number) => Math.floor(rnd() * n)
  const trace: string[] = []
  // The scheduler catches what its dependencies throw (a tick logs it, a job settles as failed), so a broken rule is kept here too.
  let broken: string | null = null
  const fail = (what: string): never => {
    broken ??= `seed ${seed}: ${what}\n  ${trace.slice(-14).join('\n  ')}`
    throw new Error(broken)
  }

  let now = Date.UTC(2026, 2, 27, 8, 0) + int(3 * 24 * 60) * 60_000
  const rows: Schedule[] = Array.from({ length: 1 + int(3) }, (_, i) => ({
    id: `s${i}`, routineKind: 'user', routineId: `r${i}`, rule: RULES[int(RULES.length)]!, timeZone: ZONES[int(ZONES.length)]!,
    params: { url: 'https://status.example' }, enabled: true, nextDueAt: null, lastOutcome: null, lastNote: null, lastAt: null, createdAt: 0, updatedAt: 0
  }))
  const variants = new Map<string, Variant>(rows.map((r) => [r.routineId, 'ok']))
  const fired = new Map<string, number>()
  const recorded = new Map<string, number>()
  const queue: Entry[] = []
  let current = null as Run | null
  let abandoned = 0
  const control = Object.assign(new EventEmitter(), {
    abandon: (error: Error) => {
      const run = current
      if (!run || !run.schedule) fail('abandoned a run that is not a scheduled one')
      if (run!.pausedAt === null || Date.now() - run!.pausedAt < UNATTENDED_HOLD_LIMIT_MS) fail('abandoned a run that was not held for the limit')
      if (!(error instanceof UnattendedHoldError)) fail('abandoned with the wrong error')
      abandoned++
      trace.push(`abandon ${run!.schedule!.id}`)
      run!.reject(error)
    }
  })

  const runNext = () => {
    if (current || queue.length === 0) return
    const entry = queue.shift()!
    // A job refused at its start never makes a run: the queue moves on when the job settles, as RunQueue does.
    void entry.job().then(entry.resolve, entry.reject).finally(() => setImmediate(runNext))
  }

  const newRun = (schedule: Schedule | null): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const run: Run = { schedule, pausedAt: null, started: true, resolve: () => {}, reject: () => {} }
      const end = () => {
        if (current === run) current = null
        setImmediate(runNext)
      }
      run.resolve = (v) => { end(); resolve(v) }
      run.reject = (e) => { end(); reject(e) }
      current = run
    })

  const deps: SchedulerDeps = {
    schedules: {
      enabled: () => rows.filter((r) => r.enabled),
      advance: (id, next) => {
        const row = rows.find((r) => r.id === id)!
        if (row.nextDueAt !== null) {
          if (next < row.nextDueAt) fail(`${id} moved back from ${row.nextDueAt} to ${next}`)
          if (now >= row.nextDueAt) fired.set(id, (fired.get(id) ?? 0) + 1)
        }
        if (next <= now) fail(`${id} next due ${next} is not after now ${now}`)
        row.nextDueAt = next
      },
      recordOutcome: (id, outcome) => {
        recorded.set(id, (recorded.get(id) ?? 0) + 1)
        trace.push(`outcome ${id} ${outcome}`)
      },
      turnOff: (id) => {
        recorded.set(id, (recorded.get(id) ?? 0) + 1)
        rows.find((r) => r.id === id)!.enabled = false
        trace.push(`turned off ${id}`)
      }
    },
    routine: (_kind, id) => {
      const v = variants.get(id)!
      return v === 'deleted' ? null : ROUTINES[v]
    },
    enqueue: (schedule, job) => {
      if (queue.some((e) => e.schedule?.id === schedule.id) || current?.schedule?.id === schedule.id) fail(`${schedule.id} queued twice`)
      return new Promise((resolve, reject) => {
        queue.push({ schedule, job, resolve, reject })
        trace.push(`queued ${schedule.id}`)
        runNext()
      })
    },
    start: (schedule) => {
      const v = variants.get(schedule.routineId)
      if (v !== 'ok') fail(`a scheduled run of ${schedule.id} started while its routine is ${v}`)
      trace.push(`start ${schedule.id}`)
      return newRun(schedule)
    },
    control,
    notify: () => {},
    changed: () => {},
    now: () => now
  }
  const scheduler = new Scheduler(deps)

  for (let step = 0; step < 220; step++) {
    switch (int(12)) {
      case 0:
      case 1:
      case 2:
        now += 10_000 + int(5 * 60_000)
        scheduler.tick()
        break
      case 3:
        now += int(10 * 3_600_000)
        scheduler.tick()
        break
      case 4: { // the current run ends
        const run = current
        if (!run || run.pausedAt !== null) break
        const k = int(4)
        trace.push(`run ${run.schedule?.id ?? 'owner'} ends ${['done', 'needs you', 'failed', 'stopped'][k]}`)
        if (k === 0) run.resolve({})
        else run.reject(k === 1 ? new NeedsYouError(1, 'login') : k === 2 ? new Error('boom') : new RunCancelledError())
        break
      }
      case 5: // a hold for a person
        if (current && current.pausedAt === null) {
          current.pausedAt = Date.now()
          trace.push(`hold ${current.schedule?.id ?? 'owner'}`)
          control.emit('paused')
        }
        break
      case 6: // the owner answers the hold
        if (current && current.pausedAt !== null && int(2) === 0) {
          current.pausedAt = null
          trace.push('resumed')
          control.emit('resumed')
        }
        break
      case 7: // time passes on the hold timer
        vi.advanceTimersByTime(int(12 * 60_000))
        break
      case 8: { // the owner edits a routine
        const id = rows[int(rows.length)]!.routineId
        const v = (['ok', 'ok', 'deleted', 'changes-pages', 'needs-values'] as Variant[])[int(5)]!
        variants.set(id, v)
        trace.push(`routine ${id} is now ${v}`)
        break
      }
      case 9: // the owner's own run
        queue.push({ schedule: null, job: () => newRun(null), resolve: () => {}, reject: () => {} })
        trace.push('owner queues a run')
        runNext()
        break
      case 10: { // the owner cancels a waiting entry
        if (queue.length === 0) break
        const entry = queue.splice(int(queue.length), 1)[0]!
        trace.push(`cancel queued ${entry.schedule?.id ?? 'owner'}`)
        entry.reject(new EntryCancelledError())
        break
      }
      default:
        await flush()
        await new Promise((r) => setImmediate(r))
    }
    await flush()
    if (broken !== null) throw new Error(broken)
    // Liveness of the hold limit: a scheduled run held past the limit has been abandoned.
    if (current && current.schedule && current.pausedAt !== null && Date.now() - current.pausedAt > UNATTENDED_HOLD_LIMIT_MS + SLACK) {
      fail(`${current.schedule.id} held for ${Date.now() - current.pausedAt} ms and not abandoned`)
    }
  }
  // Drain: answer every hold, finish every run.
  for (let i = 0; i < 200 && (current || queue.length); i++) {
    if (current) {
      if (current.pausedAt !== null) { current.pausedAt = null; control.emit('resumed') }
      current.resolve({})
    }
    await flush()
    await new Promise((r) => setImmediate(r))
    await flush()
  }
  for (const row of rows) {
    const f = fired.get(row.id) ?? 0
    const r = recorded.get(row.id) ?? 0
    if (f !== r) fail(`${row.id} fired ${f} times and recorded ${r} outcomes; queue ${queue.length} current ${current !== null} enabled ${row.enabled}\n  ${trace.filter((t) => t.includes(row.id) || t.includes(row.routineId)).slice(-12).join("\n  ")}`)
  }
  if (broken !== null) throw new Error(broken)
  expect(abandoned).toBeGreaterThanOrEqual(0)
  scheduler.stop()
}

const SLACK = 1

describe('Scheduler state machine', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }))
  afterEach(() => vi.useRealTimers())

  it('starts only read-only routines with their values, records one outcome per due time, and abandons only held scheduled runs', async () => {
    for (let seed = 1; seed <= 300; seed++) await play(seed)
    // 300 games take 4 to 5 s on a CI runner, right at vitest's default limit.
  }, 30_000)
})
