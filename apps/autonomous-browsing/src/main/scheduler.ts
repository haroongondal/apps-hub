import { requiredParams } from '../shared/routines'
import {
  SCHEDULER_TICK_MS,
  UNATTENDED_HOLD_LIMIT_MS,
  noteFor,
  noticeFor,
  outcomeOf,
  planTick,
  ScheduleRefusedError,
  scheduleBlockers,
  type Schedule,
  type ScheduledEnd
} from '../shared/schedule'
import type { RoutineDefinition } from '../shared/types'
import { EntryCancelledError } from './automation/run-queue'
import { NeedsYouError, RunCancelledError, UnattendedHoldError } from './automation/session'
import type { SessionControl } from './automation/session-control'
import type { ScheduleStore } from './db/schedules'

export interface ScheduledRoutine {
  name: string
  definition: RoutineDefinition
}

export interface SchedulerDeps {
  schedules: Pick<ScheduleStore, 'enabled' | 'advance' | 'recordOutcome' | 'turnOff'>
  routine: (kind: 'system' | 'user', id: string) => ScheduledRoutine | null
  enqueue: (schedule: Schedule, job: () => Promise<unknown>) => Promise<unknown>
  start: (schedule: Schedule) => Promise<unknown>
  control: Pick<SessionControl, 'on' | 'abandon'>
  notify: (title: string, body: string) => void
  changed: () => void
  now?: () => number
}

export class Scheduler {
  private readonly deps: SchedulerDeps
  private readonly inFlight = new Set<string>()
  private activeId: string | null = null
  private holdTimer: ReturnType<typeof setTimeout> | null = null
  private interval: ReturnType<typeof setInterval> | null = null
  private stopped = false

  constructor(deps: SchedulerDeps) {
    this.deps = deps
    deps.control.on('paused', () => this.armHoldTimer())
    deps.control.on('resumed', () => this.clearHoldTimer())
  }

  start(): void {
    this.tick()
    this.interval = setInterval(() => this.tick(), SCHEDULER_TICK_MS)
  }

  stop(): void {
    this.stopped = true
    if (this.interval !== null) clearInterval(this.interval)
    this.interval = null
    this.clearHoldTimer()
  }

  tick(): void {
    if (this.stopped) return
    const now = this.now()
    for (const schedule of this.deps.schedules.enabled()) {
      try {
        this.consider(schedule, now)
      } catch (error) {
        console.error('[schedules] could not check a schedule:', error)
      }
    }
  }

  private consider(schedule: Schedule, now: number): void {
    const plan = planTick(schedule.rule, schedule.timeZone, schedule.nextDueAt, now)
    if (plan.nextDueAt !== schedule.nextDueAt) {
      this.deps.schedules.advance(schedule.id, plan.nextDueAt)
      this.deps.changed()
    }
    if (plan.action === 'wait') return

    const routine = this.deps.routine(schedule.routineKind, schedule.routineId)
    const name = routine?.name ?? schedule.routineId
    if (plan.action === 'skip') {
      this.settle(schedule, name, { kind: 'missed' })
      return
    }
    if (this.inFlight.has(schedule.id)) {
      this.settle(schedule, name, { kind: 'still-running' })
      return
    }
    const refusal = refusalFor(routine, schedule)
    if (refusal) {
      this.settle(schedule, name, refusal)
      return
    }
    this.launch(schedule, name)
  }

  private launch(schedule: Schedule, name: string): void {
    this.inFlight.add(schedule.id)
    let refusedAtStart: ScheduledEnd | null = null
    const job = async (): Promise<unknown> => {
      refusedAtStart = refusalFor(this.deps.routine(schedule.routineKind, schedule.routineId), schedule)
      if (refusedAtStart) throw new ScheduleRefusedError(noteFor(refusedAtStart))
      this.activeId = schedule.id
      try {
        return await this.deps.start(schedule)
      } finally {
        this.activeId = null
        this.clearHoldTimer()
      }
    }

    let queued: Promise<unknown>
    try {
      queued = this.deps.enqueue(schedule, job)
    } catch (error) {
      queued = Promise.reject(error)
    }
    queued
      .then(
        () => this.settle(schedule, name, { kind: 'done' }),
        (error: unknown) => this.settle(schedule, name, refusedAtStart ?? endFor(error))
      )
      .finally(() => this.inFlight.delete(schedule.id))
  }

  private settle(schedule: Schedule, name: string, end: ScheduledEnd): void {
    if (this.stopped) return
    const at = this.now()
    try {
      if (end.kind === 'turned-off') this.deps.schedules.turnOff(schedule.id, noteFor(end), at)
      else this.deps.schedules.recordOutcome(schedule.id, outcomeOf(end), noteFor(end), at)
    } catch (error) {
      console.error('[schedules] could not record an outcome:', error)
    }
    this.deps.changed()
    const notice = noticeFor(name, end)
    if (notice) this.deps.notify(notice.title, notice.body)
  }

  // Only a hold on the scheduled run itself is timed; an owner's own run may wait as long as they like.
  private armHoldTimer(): void {
    if (this.activeId === null || this.holdTimer !== null) return
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null
      if (this.activeId === null) return
      this.deps.control.abandon(new UnattendedHoldError(UNATTENDED_HOLD_LIMIT_MS / 60_000))
    }, UNATTENDED_HOLD_LIMIT_MS)
  }

  private clearHoldTimer(): void {
    if (this.holdTimer === null) return
    clearTimeout(this.holdTimer)
    this.holdTimer = null
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now()
  }
}

function refusalFor(routine: ScheduledRoutine | null, schedule: Schedule): ScheduledEnd | null {
  if (!routine) return { kind: 'turned-off', why: 'deleted' }
  if (scheduleBlockers(routine.definition).length > 0) return { kind: 'turned-off', why: 'changes-pages' }
  if (requiredParams(routine.definition, schedule.params).length > 0) return { kind: 'turned-off', why: 'needs-values' }
  return null
}

function endFor(error: unknown): ScheduledEnd {
  if (error instanceof NeedsYouError) return { kind: 'needs-you', stepIndex: error.stepIndex }
  if (error instanceof UnattendedHoldError) return { kind: 'held-too-long' }
  if (error instanceof ScheduleRefusedError) return { kind: 'turned-off', why: 'changes-pages' }
  if (error instanceof RunCancelledError || error instanceof EntryCancelledError) return { kind: 'stopped' }
  return { kind: 'failed' }
}
