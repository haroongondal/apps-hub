import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MISSED_AFTER_MS,
  ScheduleRefusedError,
  assertStillSchedulable,
  assertScheduleInput,
  assertScheduleRule,
  describeRule,
  isTimeZone,
  nextRunAfter,
  noteFor,
  noticeFor,
  outcomeOf,
  planTick,
  scheduleBlockers,
  scheduleRefusal,
  wallTimeAt,
  type ScheduleRule,
  type ScheduledEnd
} from '../src/shared/schedule'
import type { ActionStep } from '../src/shared/types'

const HOUR = 3_600_000

function runsBetween(rule: ScheduleRule, timeZone: string, fromMs: number, toMs: number): number[] {
  const runs: number[] = []
  let at = nextRunAfter(rule, timeZone, fromMs)
  while (at < toMs) {
    runs.push(at)
    at = nextRunAfter(rule, timeZone, at)
  }
  return runs
}

function local(instant: number, timeZone: string): string {
  const wall = wallTimeAt(instant, timeZone)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}`
}

describe('nextRunAfter', () => {
  it('runs a daily time later the same day, then the next day', () => {
    const rule: ScheduleRule = { every: 'day', hour: 9, minute: 0 }
    const from = Date.UTC(2026, 5, 10, 7, 0)
    const first = nextRunAfter(rule, 'Europe/London', from)
    expect(first).toBe(Date.UTC(2026, 5, 10, 8, 0))
    expect(nextRunAfter(rule, 'Europe/London', first)).toBe(Date.UTC(2026, 5, 11, 8, 0))
  })

  it('never returns the instant it was given, so a run that just happened is not repeated', () => {
    const rule: ScheduleRule = { every: 'day', hour: 9, minute: 0 }
    const nine = Date.UTC(2026, 5, 10, 8, 0)
    expect(nextRunAfter(rule, 'Europe/London', nine)).toBeGreaterThan(nine)
  })

  it('skips Saturday and Sunday for a weekday schedule', () => {
    const rule: ScheduleRule = { every: 'weekday', hour: 9, minute: 0 }
    const fridayAfterNine = Date.UTC(2026, 11, 4, 10, 0)
    expect(local(nextRunAfter(rule, 'UTC', fridayAfterNine), 'UTC')).toBe('2026-12-07 09:00')
  })

  it('runs an hourly schedule at its minute past each hour', () => {
    const rule: ScheduleRule = { every: 'hour', minute: 15 }
    const runs = runsBetween(rule, 'UTC', Date.UTC(2026, 0, 1, 0, 0), Date.UTC(2026, 0, 1, 3, 0))
    expect(runs.map((at) => local(at, 'UTC'))).toEqual(['2026-01-01 00:15', '2026-01-01 01:15', '2026-01-01 02:15'])
  })

  it('handles a zone whose offset is not a whole hour', () => {
    const rule: ScheduleRule = { every: 'hour', minute: 0 }
    const at = nextRunAfter(rule, 'Asia/Kolkata', Date.UTC(2026, 0, 1, 0, 10))
    expect(local(at, 'Asia/Kolkata')).toBe('2026-01-01 06:00')
    expect(at).toBe(Date.UTC(2026, 0, 1, 0, 30))
  })

  it('runs a 02:30 daily time once on New York’s spring-forward day, an hour late', () => {
    const rule: ScheduleRule = { every: 'day', hour: 2, minute: 30 }
    const runs = runsBetween(rule, 'America/New_York', Date.UTC(2026, 2, 7, 5, 0), Date.UTC(2026, 2, 10, 5, 0))
    expect(runs.map((at) => local(at, 'America/New_York'))).toEqual([
      '2026-03-07 02:30',
      '2026-03-08 03:30',
      '2026-03-09 02:30'
    ])
  })

  it('runs a 01:30 daily time once on New York’s fall-back day, at the first 01:30', () => {
    const rule: ScheduleRule = { every: 'day', hour: 1, minute: 30 }
    const runs = runsBetween(rule, 'America/New_York', Date.UTC(2026, 9, 31, 4, 0), Date.UTC(2026, 10, 3, 4, 0))
    expect(runs).toEqual([Date.UTC(2026, 9, 31, 5, 30), Date.UTC(2026, 10, 1, 5, 30), Date.UTC(2026, 10, 2, 6, 30)])
  })

  it('runs once on each of London’s two changes', () => {
    const rule: ScheduleRule = { every: 'day', hour: 1, minute: 30 }
    const spring = runsBetween(rule, 'Europe/London', Date.UTC(2026, 2, 29, 0, 0), Date.UTC(2026, 2, 30, 0, 0))
    expect(spring).toEqual([Date.UTC(2026, 2, 29, 1, 30)])
    expect(local(spring[0] ?? 0, 'Europe/London')).toBe('2026-03-29 02:30')

    const autumn = runsBetween(rule, 'Europe/London', Date.UTC(2026, 9, 24, 23, 0), Date.UTC(2026, 9, 25, 23, 0))
    expect(autumn).toEqual([Date.UTC(2026, 9, 25, 0, 30)])
  })

  it('runs every real hour across a clock change, so none is doubled or lost by mistake', () => {
    const rule: ScheduleRule = { every: 'hour', minute: 15 }
    const fallBack = runsBetween(rule, 'America/New_York', Date.UTC(2026, 10, 1, 4, 0), Date.UTC(2026, 10, 1, 9, 0))
    expect(fallBack).toHaveLength(5)
    const springForward = runsBetween(rule, 'America/New_York', Date.UTC(2026, 2, 8, 5, 0), Date.UTC(2026, 2, 8, 9, 0))
    expect(springForward).toHaveLength(4)
    expect(springForward.map((at) => local(at, 'America/New_York'))).toEqual([
      '2026-03-08 00:15',
      '2026-03-08 01:15',
      '2026-03-08 03:15',
      '2026-03-08 04:15'
    ])
  })
})

describe('planTick: a missed time is skipped, never caught up', () => {
  const rule: ScheduleRule = { every: 'day', hour: 9, minute: 0 }
  const due = Date.UTC(2026, 5, 10, 9, 0)

  it('waits before the time', () => {
    expect(planTick(rule, 'UTC', due, due - 1)).toEqual({ action: 'wait', nextDueAt: due })
  })

  it('runs at the time and moves on to the next one', () => {
    expect(planTick(rule, 'UTC', due, due + 30_000)).toEqual({ action: 'run', nextDueAt: due + 24 * HOUR })
  })

  it('still runs a tick that came a little late', () => {
    expect(planTick(rule, 'UTC', due, due + MISSED_AFTER_MS).action).toBe('run')
  })

  it('skips a time found too late, and does not run it afterwards', () => {
    const wokeUp = due + 3 * HOUR
    const plan = planTick(rule, 'UTC', due, wokeUp)
    expect(plan.action).toBe('skip')
    expect(plan.nextDueAt).toBe(due + 24 * HOUR)
    expect(planTick(rule, 'UTC', plan.nextDueAt, wokeUp + 60_000).action).toBe('wait')
  })

  it('skips once, not once per missed time, after days away', () => {
    const plan = planTick(rule, 'UTC', due, due + 3 * 24 * HOUR + HOUR)
    expect(plan.action).toBe('skip')
    expect(plan.nextDueAt).toBe(due + 4 * 24 * HOUR)
  })

  it('works out the first time when none is stored yet, without running', () => {
    expect(planTick(rule, 'UTC', null, due - HOUR)).toEqual({ action: 'wait', nextDueAt: due })
  })
})

describe('the read-only gate', () => {
  it('lets through an automation that only opens its sites, waits, reads, checks and takes screenshots', () => {
    const steps: ActionStep[] = [
      { kind: 'navigate', url: 'https://status.example' },
      { kind: 'wait', ms: 500 },
      { kind: 'scroll', to: 'bottom' },
      { kind: 'extract', selector: 'main', into: 'body' },
      { kind: 'assert', selector: '#ok' },
      { kind: 'screenshot' }
    ]
    expect(scheduleBlockers({ steps })).toEqual([])
    expect(scheduleRefusal({ steps })).toBeNull()
  })

  it('refuses a click, a type and a select, naming the first one', () => {
    const steps: ActionStep[] = [
      { kind: 'navigate', url: 'https://shop.example' },
      { kind: 'click', selector: '#buy' },
      { kind: 'type', selector: '#q', text: 'x' },
      { kind: 'select', selector: '#size', value: 'L' }
    ]
    expect(scheduleBlockers({ steps }).map((blocker) => blocker.index)).toEqual([1, 2, 3])
    expect(scheduleRefusal({ steps })).toMatch(/^Step 2 is a "click" step/)
  })

  it('lets the run refuse a routine edited to change pages after it was scheduled', () => {
    expect(() => assertStillSchedulable({ steps: [{ kind: 'navigate', url: 'https://a.example' }] })).not.toThrow()
    expect(() => assertStillSchedulable({ steps: [{ kind: 'click', selector: '#buy' }] })).toThrow(ScheduleRefusedError)
  })

  it('refuses a step kind it does not know, because the dry-run list is default-deny', () => {
    const steps = [{ kind: 'download', url: 'https://x.example/f' }] as unknown as ActionStep[]
    expect(scheduleBlockers({ steps })).toEqual([{ index: 0, kind: 'download' }])
  })

  it('agrees with the shipped automations: the health check can be scheduled, the search cannot', () => {
    const read = (name: string): { steps: ActionStep[] } =>
      JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'updates', name), 'utf8')).definition
    expect(scheduleRefusal(read('web-health-check.json'))).toBeNull()
    expect(scheduleRefusal(read('search-and-capture.json'))).toMatch(/Step 3 is a "type" step/)
  })
})

describe('what a schedule tells the owner', () => {
  const ends: ScheduledEnd[] = [
    { kind: 'done' },
    { kind: 'needs-you', stepIndex: 2 },
    { kind: 'held-too-long' },
    { kind: 'failed' },
    { kind: 'stopped' },
    { kind: 'missed' },
    { kind: 'still-running' },
    { kind: 'turned-off', why: 'changes-pages' }
  ]

  it('notifies only on a failure or when it needs you', () => {
    const notified = ends.filter((end) => noticeFor('Morning check', end) !== null).map((end) => outcomeOf(end))
    expect(notified).toEqual(['needs-you', 'needs-you', 'failed', 'turned-off'])
  })

  it('titles the notice with the automation name and keeps the body to fixed words', () => {
    expect(noticeFor('Morning check', { kind: 'needs-you', stepIndex: 2 })).toEqual({
      title: 'Morning check',
      body: 'Step 3 needs you, so the scheduled run stopped. Open Autonomous Browsing to see it.'
    })
    expect(noticeFor('Morning check', { kind: 'held-too-long' })?.body).toMatch(/waited 10 minutes/)
  })

  it('says why a time was skipped', () => {
    expect(noteFor({ kind: 'missed' })).toMatch(/closed or the computer was asleep/)
    expect(outcomeOf({ kind: 'missed' })).toBe('skipped')
  })

  it('describes each kind of rule in plain words', () => {
    expect(describeRule({ every: 'day', hour: 9, minute: 0 })).toBe('Every day at 09:00')
    expect(describeRule({ every: 'weekday', hour: 17, minute: 30 })).toBe('Every weekday at 17:30')
    expect(describeRule({ every: 'hour', minute: 5 })).toBe('Every hour at 05 minutes past')
  })
})

describe('assertScheduleInput', () => {
  const valid = { routineKind: 'system', routineId: 'sys.web-health-check', rule: { every: 'day', hour: 9, minute: 0 } }

  it('accepts a valid schedule and fills in empty params', () => {
    expect(assertScheduleInput(valid)).toEqual({ ...valid, params: {} })
  })

  it('rejects unknown fields, at the top and in the rule', () => {
    expect(() => assertScheduleInput({ ...valid, catchUp: true })).toThrow(/unknown field "catchUp"/)
    expect(() => assertScheduleRule({ every: 'hour', minute: 0, hour: 3 })).toThrow(/unknown field "hour"/)
  })

  it('rejects times that do not exist on a clock', () => {
    expect(() => assertScheduleRule({ every: 'day', hour: 24, minute: 0 })).toThrow(/hour/)
    expect(() => assertScheduleRule({ every: 'day', hour: 9, minute: 7.5 })).toThrow(/minute/)
    expect(() => assertScheduleRule({ every: 'month', hour: 9, minute: 0 })).toThrow(/every/)
  })

  it('rejects params that are not text', () => {
    expect(() => assertScheduleInput({ ...valid, params: { url: 3 } })).toThrow(/param "url"/)
  })

  it('knows a real time zone from a made-up one', () => {
    expect(isTimeZone('Asia/Karachi')).toBe(true)
    expect(isTimeZone('Mars/Olympus')).toBe(false)
  })
})
