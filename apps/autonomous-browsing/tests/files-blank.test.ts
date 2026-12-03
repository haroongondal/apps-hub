import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Wave 27 (E4). The renderer has no DOM in these tests, so this reads the source of the empty Import and export pane.
const src = readFileSync(join(__dirname, '../src/renderer/src/App.tsx'), 'utf8')
const blank = /function FilesBlank\([\s\S]*?\n}\n/.exec(src)?.[0] ?? ''

describe('the empty Import and export pane', () => {
  it('no longer says only "Nothing to show"', () => {
    expect(blank).not.toMatch(/'Nothing to show'/)
    expect(blank).toMatch(/'Export or import an automation'/)
  })

  it('offers Import from a file, also after a save or a failed file, and says where Export is', () => {
    expect(blank).toMatch(/<Button[^>]*onClick=\{onImport\}>\s*Import from a file\s*<\/Button>/)
    expect(blank.match(/\{importButton\}/g)?.length).toBe(2)
    expect(blank).toMatch(/choose Export on an automation in the list/)
  })

  it('starts the same import as the list does', () => {
    expect(src).toMatch(/<FilesBlank [^>]*onImport=\{\(\) => void files\.beginImport\(\)\}/)
  })
})
