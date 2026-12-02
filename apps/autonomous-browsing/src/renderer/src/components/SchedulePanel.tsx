import { useState, type FormEvent, type ReactNode } from 'react'
import { describeRule, scheduleRefusal, UNATTENDED_HOLD_LIMIT_MS, type Schedule } from '../../../shared/schedule'
import type { SystemRoutine, UserRoutine } from '../../../shared/types'
import { formFromRule, ruleFromForm, whenLine, type ScheduleForm } from '../lib/schedule-view'
import { Button, uiStyles } from './ui'
import styles from './automations.module.css'

interface SchedulePanelProps {
  routine: SystemRoutine | UserRoutine
  kind: 'system' | 'user'
  params: Record<string, string>
  schedule: Schedule | null
}

const HOLD_MINUTES = UNATTENDED_HOLD_LIMIT_MS / 60_000

export function SchedulePanel({ routine, kind, params, schedule }: SchedulePanelProps): ReactNode {
  const [form, setForm] = useState<ScheduleForm>(() => formFromRule(schedule?.rule ?? null))
  const [problem, setProblem] = useState<string | null>(null)
  const refusal = scheduleRefusal(routine.definition)

  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work()
      setProblem(null)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const built = ruleFromForm(form)
    if ('problem' in built) {
      setProblem(built.problem)
      return
    }
    await attempt(() => window.api.schedules.save({ routineKind: kind, routineId: routine.id, rule: built.rule, params }))
  }

  if (refusal && !schedule) {
    return (
      <div className={styles.sites}>
        <p className={styles.hint}>{refusal}</p>
      </div>
    )
  }

  return (
    <div className={styles.sites}>
      {schedule ? <ScheduleStatus schedule={schedule} /> : null}
      {refusal ? (
        <p className={styles.rowError}>{refusal} The schedule turns itself off at its next time.</p>
      ) : (
        <form className={styles.siteForm} onSubmit={(event) => void save(event)}>
          <select
            className={uiStyles.input}
            aria-label="How often"
            value={form.every}
            onChange={(event) => setForm({ ...form, every: event.target.value as ScheduleForm['every'] })}
          >
            <option value="day">Every day</option>
            <option value="weekday">Every weekday</option>
            <option value="hour">Every hour</option>
          </select>
          {form.every === 'hour' ? (
            <input
              className={uiStyles.input}
              type="number"
              min={0}
              max={59}
              aria-label="Minutes past the hour"
              value={form.minute}
              onChange={(event) => setForm({ ...form, minute: event.target.value })}
            />
          ) : (
            <input
              className={uiStyles.input}
              type="time"
              aria-label="Time"
              value={form.time}
              onChange={(event) => setForm({ ...form, time: event.target.value })}
            />
          )}
          <Button variant="secondary" size="sm" type="submit">
            {schedule ? 'Save' : 'Schedule'}
          </Button>
        </form>
      )}
      <div className={styles.actions}>
        {schedule && !refusal ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => void attempt(() => window.api.schedules.setEnabled(schedule.id, !schedule.enabled))}
          >
            {schedule.enabled ? 'Turn off' : 'Turn on'}
          </Button>
        ) : null}
        {schedule ? (
          <Button variant="quiet" size="sm" onClick={() => void attempt(() => window.api.schedules.remove(schedule.id))}>
            Remove schedule
          </Button>
        ) : null}
      </div>
      <p className={styles.hint}>
        It runs only while this app is open, with the values filled in above. A time missed while the app is closed
        or the computer is asleep is skipped, not made up later. It never asks the AI to fix a step: if a step fails,
        the run stops and you get a notification. If it waits {HOLD_MINUTES} minutes for you, it stops.
      </p>
      {problem ? <p className={styles.rowError}>{problem}</p> : null}
    </div>
  )
}

function ScheduleStatus({ schedule }: { schedule: Schedule }): ReactNode {
  const next =
    schedule.enabled && schedule.nextDueAt !== null ? `Next: ${whenLine(schedule.nextDueAt, schedule.timeZone)}.` : 'Off.'
  const values = Object.entries(schedule.params).map(([name, value]) => `${name} ${value}`)
  return (
    <>
      <p className={styles.hint}>
        {describeRule(schedule.rule)} ({schedule.timeZone}). {next}
      </p>
      {values.length > 0 ? <p className={styles.hint}>With {values.join(', ')}.</p> : null}
      {schedule.lastNote && schedule.lastAt !== null ? (
        <p className={schedule.lastOutcome === 'needs-you' || schedule.lastOutcome === 'failed' ? styles.rowError : styles.hint}>
          Last time, {whenLine(schedule.lastAt, schedule.timeZone)}: {schedule.lastNote}.
        </p>
      ) : null}
    </>
  )
}
