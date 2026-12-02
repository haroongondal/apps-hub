import { useState, type FormEvent, type ReactNode } from 'react'
import { addAllowedHost, removeAllowedHost, routineHosts } from '../../../shared/nav-scope'
import type { RoutineDefinition, SystemRoutine, UserRoutine } from '../../../shared/types'
import { Button, Mono, uiStyles } from './ui'
import styles from './automations.module.css'

interface AllowedSitesProps {
  routine: SystemRoutine | UserRoutine
  editable: boolean
  params: Record<string, string>
}

export function AllowedSites({ routine, editable, params }: AllowedSitesProps): ReactNode {
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const listed = routine.definition.allowedHosts ?? []
  const fromSteps = routineHosts({ ...routine.definition, allowedHosts: [] }, params)

  const store = async (definition: RoutineDefinition): Promise<boolean> => {
    const user = routine as UserRoutine
    try {
      await window.api.user.save({
        id: user.id,
        name: user.name,
        description: user.description ?? undefined,
        definition,
        source: user.source
      })
      setProblem(null)
      return true
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      return false
    }
  }

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const edit = addAllowedHost(routine.definition, draft)
    if (!edit.ok) {
      setProblem(edit.problem)
      return
    }
    if (await store(edit.definition)) setDraft('')
  }

  return (
    <div className={styles.sites}>
      <p className={styles.hint}>
        It may open only these sites. Anything else stops the run, so a page cannot send it somewhere new.
      </p>
      <ul className={styles.siteList}>
        {fromSteps.map((host) => (
          <li key={`step-${host}`} className={styles.site}>
            <Mono>{host}</Mono>
            <span className={styles.hint}>from its steps</span>
          </li>
        ))}
        {listed.map((host) => (
          <li key={`listed-${host}`} className={styles.site}>
            <Mono>{host}</Mono>
            {editable ? (
              <Button variant="quiet" size="sm" onClick={() => void store(removeAllowedHost(routine.definition, host))}>
                Remove
              </Button>
            ) : (
              <span className={styles.hint}>listed in its file</span>
            )}
          </li>
        ))}
      </ul>
      {fromSteps.length === 0 && listed.length === 0 ? (
        <p className={styles.hint}>None yet: it can work only on the page that is already open.</p>
      ) : null}
      {editable ? (
        <form className={styles.siteForm} onSubmit={(event) => void add(event)}>
          <input
            className={uiStyles.input}
            type="text"
            aria-label="Another site this automation may open"
            placeholder="example.com"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button variant="secondary" size="sm" type="submit" disabled={draft.trim() === ''}>
            Add site
          </Button>
        </form>
      ) : (
        <p className={styles.hint}>
          To add one, list it under <code>allowedHosts</code> in this automation&apos;s file in <code>updates/</code>.
        </p>
      )}
      {problem ? <p className={styles.rowError}>{problem}</p> : null}
    </div>
  )
}
