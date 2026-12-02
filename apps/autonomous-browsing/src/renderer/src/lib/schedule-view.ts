import type { ScheduleRule } from '../../../shared/schedule'

export interface ScheduleForm {
  every: ScheduleRule['every']
  time: string
  minute: string
}

const DEFAULT_FORM: ScheduleForm = { every: 'day', time: '09:00', minute: '0' }

function twoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

export function formFromRule(rule: ScheduleRule | null): ScheduleForm {
  if (!rule) return DEFAULT_FORM
  if (rule.every === 'hour') return { ...DEFAULT_FORM, every: 'hour', minute: String(rule.minute) }
  return { ...DEFAULT_FORM, every: rule.every, time: `${twoDigits(rule.hour)}:${twoDigits(rule.minute)}` }
}

export function ruleFromForm(form: ScheduleForm): { rule: ScheduleRule } | { problem: string } {
  if (form.every === 'hour') {
    const minute = Number(form.minute.trim())
    if (form.minute.trim() === '' || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      return { problem: 'Pick a minute from 0 to 59.' }
    }
    return { rule: { every: 'hour', minute } }
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(form.time.trim())
  const hour = Number(match?.[1])
  const minute = Number(match?.[2])
  if (!match || hour > 23 || minute > 59) return { problem: 'Pick a time such as 09:00.' }
  return { rule: { every: form.every, hour, minute } }
}

export function whenLine(at: number, timeZone: string): string {
  return new Date(at).toLocaleString(undefined, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })
}
