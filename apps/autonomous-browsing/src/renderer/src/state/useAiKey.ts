import { useCallback, useEffect, useState } from 'react'
import type { AiKeyStatus } from '../../../shared/types'

export interface AiKeyState {
  status: AiKeyStatus | null
  problem: string | null
  busy: boolean
  save: (key: string) => Promise<boolean>
  remove: () => Promise<void>
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useAiKey(): AiKeyState {
  const [status, setStatus] = useState<AiKeyStatus | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api.settings.aiKeyStatus().then(setStatus, (error: unknown) => setProblem(messageOf(error)))
  }, [])

  const save = useCallback(async (key: string): Promise<boolean> => {
    setBusy(true)
    setProblem(null)
    try {
      setStatus(await window.api.settings.saveAiKey(key))
      return true
    } catch (error) {
      setProblem(messageOf(error))
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  const remove = useCallback(async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      setStatus(await window.api.settings.removeAiKey())
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }, [])

  return { status, problem, busy, save, remove }
}
