import { describe, expect, it } from 'vitest'
import { duration } from '../src/renderer/src/lib/format'

describe('duration', () => {
  it('keeps short and whole spans as they were', () => {
    expect(duration(0, 250)).toBe('250ms')
    expect(duration(0, 1500)).toBe('1.5s')
    expect(duration(0, 42_000)).toBe('42s')
    expect(duration(0, 125_000)).toBe('2m 5s')
  })

  it('never shows 60 seconds: a span that rounds up to a whole minute carries into the minutes', () => {
    expect(duration(0, 59_600)).toBe('1m 0s')
    expect(duration(0, 119_700)).toBe('2m 0s')
    expect(duration(0, 3_599_800)).toBe('60m 0s')
  })

  it('a span just under ten seconds that rounds to ten says 10s, not 10.0s', () => {
    expect(duration(0, 9_960)).toBe('10s')
    expect(duration(0, 9_940)).toBe('9.9s')
  })
})
