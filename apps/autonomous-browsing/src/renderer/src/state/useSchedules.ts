import { useEffect, useState } from 'react'
import type { Schedule } from '../../../shared/schedule'

export function scheduleKey(kind: 'system' | 'user', id: string): string {
  return `${kind}:${id}`
}

export function useSchedules(): Map<string, Schedule> {
  const [schedules, setSchedules] = useState<Map<string, Schedule>>(new Map())

  useEffect(() => {
    const refresh = (): void => {
      window.api.schedules.list().then(
        (rows) => setSchedules(new Map(rows.map((row) => [scheduleKey(row.routineKind, row.routineId), row]))),
        () => setSchedules(new Map())
      )
    }
    refresh()
    return window.api.schedules.onChanged(refresh)
  }, [])

  return schedules
}
