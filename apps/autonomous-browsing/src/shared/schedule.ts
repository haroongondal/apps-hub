import { classifyStep } from './dry-run'
import type { ActionStep } from './types'

export type ScheduleRule =
  | { every: 'hour'; minute: number }
  | { every: 'day' | 'weekday'; hour: number; minute: number }

export type ScheduleOutcome = 'done' | 'needs-you' | 'failed' | 'stopped' | 'skipped' | 'turned-off'

export interface Schedule {
  id: string
  routineKind: 'system' | 'user'
  routineId: string
  rule: ScheduleRule
  timeZone: string
  params: Record<string, string>
  enabled: boolean
  nextDueAt: number | null
  lastOutcome: ScheduleOutcome | null
  lastNote: string | null
  lastAt: number | null
  createdAt: number
  updatedAt: number
}

export interface ScheduleInput {
  routineKind: 'system' | 'user'
  routineId: string
  rule: ScheduleRule
  params: Record<string, string>
}

export type ScheduledEnd =
  | { kind: 'done' }
  | { kind: 'needs-you'; stepIndex: number }
  | { kind: 'held-too-long' }
  | { kind: 'failed' }
  | { kind: 'stopped' }
  | { kind: 'missed' }
  | { kind: 'still-running' }
  | { kind: 'turned-off'; why: 'deleted' | 'changes-pages' | 'needs-values' }

export const MISSED_AFTER_MS = 2 * 60_000
export const UNATTENDED_HOLD_LIMIT_MS = 10 * 60_000
export const SCHEDULER_TICK_MS = 30_000

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

export interface ScheduleBlocker {
  index: number
  kind: string
}

// A navigate is let through: the orchestrator holds it to the automation's own sites (default-deny).
export function scheduleBlockers(definition: { steps: ActionStep[] }): ScheduleBlocker[] {
  const blockers: ScheduleBlocker[] = []
  for (const [index, step] of definition.steps.entries()) {
    if (step.kind === 'navigate') continue
    if (classifyStep(step) === 'read-only') continue
    blockers.push({ index, kind: step.kind })
  }
  return blockers
}

export function scheduleRefusal(definition: { steps: ActionStep[] }): string | null {
  const first = scheduleBlockers(definition)[0]
  if (!first) return null
  return (
    `Step ${first.index + 1} is a "${first.kind}" step, which can change things on a page, so this automation ` +
    'cannot run on a schedule. Only automations that open their own sites, wait, scroll, read, check and take ' +
    'screenshots can.'
  )
}

export class ScheduleRefusedError extends Error {}

export function assertStillSchedulable(definition: { steps: ActionStep[] }): void {
  const refusal = scheduleRefusal(definition)
  if (refusal) throw new ScheduleRefusedError(refusal)
}

interface WallTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric'
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

export function wallTimeAt(instant: number, timeZone: string): WallTime {
  const fields: Record<string, number> = {}
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') fields[part.type] = Number(part.value)
  }
  return {
    year: fields['year'] ?? 0,
    month: fields['month'] ?? 0,
    day: fields['day'] ?? 0,
    hour: fields['hour'] ?? 0,
    minute: fields['minute'] ?? 0,
    second: fields['second'] ?? 0
  }
}

function offsetAt(instant: number, timeZone: string): number {
  const wall = wallTimeAt(instant, timeZone)
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
  return asUtc - (instant - (((instant % 1000) + 1000) % 1000))
}

function showsWallTime(instant: number, timeZone: string, wanted: WallTime): boolean {
  const seen = wallTimeAt(instant, timeZone)
  return (
    seen.year === wanted.year &&
    seen.month === wanted.month &&
    seen.day === wanted.day &&
    seen.hour === wanted.hour &&
    seen.minute === wanted.minute
  )
}

// A time the clocks skip (spring forward) runs as many minutes later as were skipped;
// a time that happens twice (fall back) runs at the first one only.
export function zonedInstant(wall: WallTime, timeZone: string): number {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute)
  const withEarlierOffset = asUtc - offsetAt(asUtc - DAY_MS, timeZone)
  const withLaterOffset = asUtc - offsetAt(asUtc + DAY_MS, timeZone)
  const matches = [withEarlierOffset, withLaterOffset].filter((instant) => showsWallTime(instant, timeZone, wall))
  if (matches.length === 0) return withEarlierOffset
  return Math.min(...matches)
}

function isWeekend(year: number, month: number, day: number): boolean {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return weekday === 0 || weekday === 6
}

function nextHourly(minute: number, timeZone: string, afterMs: number): number {
  const firstMinute = Math.floor(afterMs / MINUTE_MS) * MINUTE_MS + MINUTE_MS
  for (let candidate = firstMinute; candidate < firstMinute + 2 * DAY_MS; candidate += MINUTE_MS) {
    if (wallTimeAt(candidate, timeZone).minute === minute) return candidate
  }
  throw new Error(`no time with minute ${minute} in ${timeZone}`)
}

function nextDaily(rule: Extract<ScheduleRule, { hour: number }>, timeZone: string, afterMs: number): number {
  const today = wallTimeAt(afterMs, timeZone)
  for (let offset = 0; offset <= 8; offset++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset))
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    const day = date.getUTCDate()
    if (rule.every === 'weekday' && isWeekend(year, month, day)) continue

    const instant = zonedInstant({ year, month, day, hour: rule.hour, minute: rule.minute, second: 0 }, timeZone)
    if (instant > afterMs) return instant
  }
  throw new Error(`no time for this schedule in ${timeZone}`)
}

export function nextRunAfter(rule: ScheduleRule, timeZone: string, afterMs: number): number {
  if (rule.every === 'hour') return nextHourly(rule.minute, timeZone, afterMs)
  return nextDaily(rule, timeZone, afterMs)
}

export type TickAction = 'wait' | 'run' | 'skip'

export function planTick(
  rule: ScheduleRule,
  timeZone: string,
  nextDueAt: number | null,
  now: number
): { action: TickAction; nextDueAt: number } {
  if (nextDueAt === null) return { action: 'wait', nextDueAt: nextRunAfter(rule, timeZone, now) }
  if (now < nextDueAt) return { action: 'wait', nextDueAt }
  const action = now - nextDueAt <= MISSED_AFTER_MS ? 'run' : 'skip'
  return { action, nextDueAt: nextRunAfter(rule, timeZone, now) }
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

export function describeRule(rule: ScheduleRule): string {
  if (rule.every === 'hour') return `Every hour at ${twoDigits(rule.minute)} minutes past`
  const time = `${twoDigits(rule.hour)}:${twoDigits(rule.minute)}`
  return rule.every === 'day' ? `Every day at ${time}` : `Every weekday at ${time}`
}

export function outcomeOf(end: ScheduledEnd): ScheduleOutcome {
  switch (end.kind) {
    case 'done':
      return 'done'
    case 'needs-you':
    case 'held-too-long':
      return 'needs-you'
    case 'failed':
      return 'failed'
    case 'stopped':
      return 'stopped'
    case 'missed':
    case 'still-running':
      return 'skipped'
    case 'turned-off':
      return 'turned-off'
  }
}

const TURNED_OFF_BECAUSE: Record<Extract<ScheduledEnd, { kind: 'turned-off' }>['why'], string> = {
  deleted: 'the automation is gone',
  'changes-pages': 'the automation now has a step that can change things on a page',
  'needs-values': 'the automation now needs a value the schedule does not have'
}

export function noteFor(end: ScheduledEnd): string {
  switch (end.kind) {
    case 'done':
      return 'Finished'
    case 'needs-you':
      return `Step ${end.stepIndex + 1} needs you. A scheduled run does not repair steps, so it stopped`
    case 'held-too-long':
      return `It waited ${UNATTENDED_HOLD_LIMIT_MS / MINUTE_MS} minutes for you, then stopped`
    case 'failed':
      return 'Failed'
    case 'stopped':
      return 'Stopped by you'
    case 'missed':
      return 'Skipped: the app was closed or the computer was asleep at that time'
    case 'still-running':
      return 'Skipped: the last run had not finished'
    case 'turned-off':
      return `Turned off: ${TURNED_OFF_BECAUSE[end.why]}`
  }
}

export function noticeFor(routineName: string, end: ScheduledEnd): { title: string; body: string } | null {
  const open = 'Open Autonomous Browsing to see it.'
  switch (end.kind) {
    case 'needs-you':
      return { title: routineName, body: `Step ${end.stepIndex + 1} needs you, so the scheduled run stopped. ${open}` }
    case 'held-too-long':
      return { title: routineName, body: `The scheduled run waited ${UNATTENDED_HOLD_LIMIT_MS / MINUTE_MS} minutes for you, then stopped. ${open}` }
    case 'failed':
      return { title: routineName, body: `The scheduled run failed. ${open}` }
    case 'turned-off':
      return { title: routineName, body: `Its schedule is off because ${TURNED_OFF_BECAUSE[end.why]}.` }
    default:
      return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertKeys(value: Record<string, unknown>, allowed: string[], what: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${what} has an unknown field "${key}"`)
  }
}

function assertWhole(value: unknown, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new Error(`${what} must be a whole number from 0 to ${max}`)
  }
  return value
}

export function assertScheduleRule(value: unknown): ScheduleRule {
  if (!isRecord(value)) throw new Error('a schedule rule must be an object')
  const { every } = value
  if (every === 'hour') {
    assertKeys(value, ['every', 'minute'], 'the schedule rule')
    return { every, minute: assertWhole(value['minute'], 59, 'minute') }
  }
  if (every === 'day' || every === 'weekday') {
    assertKeys(value, ['every', 'hour', 'minute'], 'the schedule rule')
    return { every, hour: assertWhole(value['hour'], 23, 'hour'), minute: assertWhole(value['minute'], 59, 'minute') }
  }
  throw new Error('every must be "hour", "day" or "weekday"')
}

export function assertScheduleInput(value: unknown): ScheduleInput {
  if (!isRecord(value)) throw new Error('a schedule must be an object')
  assertKeys(value, ['routineKind', 'routineId', 'rule', 'params'], 'the schedule')
  const { routineKind, routineId, params } = value
  if (routineKind !== 'system' && routineKind !== 'user') throw new Error('routineKind must be "system" or "user"')
  if (typeof routineId !== 'string' || !routineId) throw new Error('routineId is required')
  const rule = assertScheduleRule(value['rule'])
  if (params === undefined) return { routineKind, routineId, rule, params: {} }
  if (!isRecord(params)) throw new Error('params must be an object')
  for (const [name, param] of Object.entries(params)) {
    if (typeof param !== 'string') throw new Error(`param "${name}" must be text`)
  }
  return { routineKind, routineId, rule, params: params as Record<string, string> }
}

export function isTimeZone(value: string): boolean {
  try {
    formatterFor(value)
    return true
  } catch {
    return false
  }
}
