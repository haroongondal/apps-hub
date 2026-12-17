import { describe, expect, it } from 'vitest'
import { RoutineNameConflictError } from '../src/main/db/user-routines'

// The message reaches the owner as it is, on the Import screen (which offers to replace) and under "Save as an automation".
describe('a name that is already taken', () => {
  it('is told in plain words, with no developer option the owner cannot use', () => {
    const message = new RoutineNameConflictError('Daily prices').message
    expect(message).toBe('An automation called "Daily prices" already exists.')
    expect(message).not.toMatch(/overwrite|user routine/)
  })
})
