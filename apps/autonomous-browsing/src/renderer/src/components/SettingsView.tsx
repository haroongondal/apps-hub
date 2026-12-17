import { useState, type FormEvent, type ReactNode } from 'react'
import { aiKeyLine, saveLabel } from '../lib/ai-key-view'
import type { AiKeyState } from '../state/useAiKey'
import { Button, Eyebrow, uiStyles } from './ui'
import shell from './app.module.css'
import styles from './settings.module.css'

export function SettingsView({ state }: { state: AiKeyState }): ReactNode {
  const [draft, setDraft] = useState('')
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const status = state.status

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (await state.save(draft)) setDraft('')
  }

  return (
    <>
      <header className={styles.header}>
        <Eyebrow>Settings</Eyebrow>
      </header>
      <div className={shell.detailBody}>
        <section className={styles.section} aria-labelledby="ai-key-title">
          <h2 id="ai-key-title" className={styles.title}>
            AI Gateway key
          </h2>
          <p className={styles.line}>{status ? aiKeyLine(status) : 'Checking for a saved key…'}</p>
          <p className={styles.hint}>
            Goal runs and repairs send the page they are working on to Claude through Vercel AI Gateway, using this key.
            Automations that run without a hitch, and dry runs, make no model call.
          </p>

          {status && status.canSave ? (
            <form className={styles.form} onSubmit={(event) => void submit(event)}>
              <label className={uiStyles.field}>
                <span className={uiStyles.fieldLabel}>{status.saved ? 'New key' : 'Key'}</span>
                <input
                  className={uiStyles.input}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <span className={styles.actions}>
                <Button variant="primary" size="sm" type="submit" disabled={state.busy || draft.trim() === ''}>
                  {saveLabel(status)}
                </Button>
                {status.saved && !confirmingRemove ? (
                  <Button variant="quiet" size="sm" onClick={() => setConfirmingRemove(true)} disabled={state.busy}>
                    Remove key
                  </Button>
                ) : null}
                {status.saved && confirmingRemove ? (
                  <>
                    <span className={styles.hint}>Remove the saved key?</span>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setConfirmingRemove(false)
                        void state.remove()
                      }}
                    >
                      Remove
                    </Button>
                    <Button variant="quiet" size="sm" onClick={() => setConfirmingRemove(false)}>
                      Keep
                    </Button>
                  </>
                ) : null}
              </span>
            </form>
          ) : null}

          {state.problem ? (
            <p className={styles.problem} role="alert">
              {state.problem}
            </p>
          ) : null}
        </section>
      </div>
    </>
  )
}
