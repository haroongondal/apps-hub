import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  assertScheduleInput,
  assertScheduleRule,
  isTimeZone,
  nextRunAfter,
  type Schedule,
  type ScheduleOutcome
} from '../../shared/schedule'

interface ScheduleRow {
  id: string
  routine_kind: 'system' | 'user'
  routine_id: string
  rule: string
  time_zone: string
  params: string
  enabled: number
  next_due_at: number | null
  last_outcome: string | null
  last_note: string | null
  last_at: number | null
  created_at: number
  updated_at: number
}

const OUTCOMES: ReadonlySet<string> = new Set(['done', 'needs-you', 'failed', 'stopped', 'skipped', 'turned-off'])

export class ScheduleStore {
  private readonly db: Database.Database

  constructor(db: Database.Database) {
    this.db = db
  }

  list(): Schedule[] {
    const rows = this.db.prepare('SELECT * FROM schedules ORDER BY created_at').all() as ScheduleRow[]
    return rows.map(toModel)
  }

  enabled(): Schedule[] {
    const rows = this.db.prepare('SELECT * FROM schedules WHERE enabled = 1 ORDER BY created_at').all() as ScheduleRow[]
    return rows.map(toModel)
  }

  get(id: string): Schedule | undefined {
    const row = this.db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as ScheduleRow | undefined
    return row ? toModel(row) : undefined
  }

  forRoutine(kind: 'system' | 'user', routineId: string): Schedule | undefined {
    const row = this.db
      .prepare('SELECT * FROM schedules WHERE routine_kind = ? AND routine_id = ?')
      .get(kind, routineId) as ScheduleRow | undefined
    return row ? toModel(row) : undefined
  }

  // Saving always turns a schedule on and counts from now, so an edit never fires a time already past.
  save(input: unknown, timeZone: string, now = Date.now()): Schedule {
    const { routineKind, routineId, rule, params } = assertScheduleInput(input)
    if (!isTimeZone(timeZone)) throw new Error(`"${timeZone}" is not a time zone this computer knows`)
    const nextDueAt = nextRunAfter(rule, timeZone, now)
    const existing = this.forRoutine(routineKind, routineId)

    if (existing) {
      this.db
        .prepare(
          `UPDATE schedules SET rule = ?, time_zone = ?, params = ?, enabled = 1, next_due_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(JSON.stringify(rule), timeZone, JSON.stringify(params), nextDueAt, now, existing.id)
      return this.require(existing.id)
    }

    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO schedules (id, routine_kind, routine_id, rule, time_zone, params, enabled, next_due_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(id, routineKind, routineId, JSON.stringify(rule), timeZone, JSON.stringify(params), nextDueAt, now, now)
    return this.require(id)
  }

  setEnabled(id: string, enabled: boolean, now = Date.now()): Schedule {
    const schedule = this.require(id)
    const nextDueAt = enabled ? nextRunAfter(schedule.rule, schedule.timeZone, now) : null
    this.db
      .prepare('UPDATE schedules SET enabled = ?, next_due_at = ?, updated_at = ? WHERE id = ?')
      .run(enabled ? 1 : 0, nextDueAt, now, id)
    return this.require(id)
  }

  advance(id: string, nextDueAt: number): void {
    this.db.prepare('UPDATE schedules SET next_due_at = ? WHERE id = ?').run(nextDueAt, id)
  }

  recordOutcome(id: string, outcome: ScheduleOutcome, note: string, at: number): void {
    this.db
      .prepare('UPDATE schedules SET last_outcome = ?, last_note = ?, last_at = ? WHERE id = ?')
      .run(outcome, note, at, id)
  }

  turnOff(id: string, note: string, at: number): void {
    this.db
      .prepare(
        `UPDATE schedules SET enabled = 0, next_due_at = NULL, last_outcome = 'turned-off', last_note = ?, last_at = ?,
           updated_at = ? WHERE id = ?`
      )
      .run(note, at, at, id)
  }

  remove(id: string): boolean {
    return this.db.prepare('DELETE FROM schedules WHERE id = ?').run(id).changes > 0
  }

  removeForRoutine(kind: 'system' | 'user', routineId: string): boolean {
    return (
      this.db.prepare('DELETE FROM schedules WHERE routine_kind = ? AND routine_id = ?').run(kind, routineId).changes > 0
    )
  }

  private require(id: string): Schedule {
    const schedule = this.get(id)
    if (!schedule) throw new Error(`no schedule with id "${id}"`)
    return schedule
  }
}

function toModel(row: ScheduleRow): Schedule {
  const outcome = row.last_outcome !== null && OUTCOMES.has(row.last_outcome) ? row.last_outcome : null
  return {
    id: row.id,
    routineKind: row.routine_kind,
    routineId: row.routine_id,
    rule: assertScheduleRule(JSON.parse(row.rule)),
    timeZone: row.time_zone,
    params: JSON.parse(row.params) as Record<string, string>,
    enabled: row.enabled === 1,
    nextDueAt: row.next_due_at,
    lastOutcome: outcome as ScheduleOutcome | null,
    lastNote: row.last_note,
    lastAt: row.last_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}
