import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The renderer has no DOM in these tests, so this reads the source of the row that names a recorded automation.
const src = readFileSync(join(__dirname, '../src/renderer/src/components/ThreadView.tsx'), 'utf8')
const row = /<div className=\{styles\.saveRow\}>[\s\S]*?\n {4}<\/div>/.exec(src)?.[0] ?? ''

describe('the row that names a recorded automation', () => {
  it('labels its name field, so a screen reader still names it once the placeholder is gone', () => {
    expect(row).toMatch(/<input\s+aria-label="Automation name"/)
  })

  it('reads out a save that failed, where it is shown', () => {
    expect(row).toMatch(/<p className=\{styles\.actionError\} role="alert">\{problem\}<\/p>/)
  })
})
