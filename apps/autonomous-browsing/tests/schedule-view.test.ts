import { describe, expect, it } from 'vitest'
import { formFromRule, ruleFromForm } from '../src/renderer/src/lib/schedule-view'

describe('the schedule form', () => {
  it('starts at every day at 09:00', () => {
    expect(formFromRule(null)).toEqual({ every: 'day', time: '09:00', minute: '0' })
  })

  it('turns each choice into a rule and back', () => {
    expect(ruleFromForm({ every: 'weekday', time: '07:05', minute: '0' })).toEqual({
      rule: { every: 'weekday', hour: 7, minute: 5 }
    })
    expect(ruleFromForm({ every: 'hour', time: '09:00', minute: '30' })).toEqual({ rule: { every: 'hour', minute: 30 } })
    expect(formFromRule({ every: 'weekday', hour: 7, minute: 5 }).time).toBe('07:05')
    expect(formFromRule({ every: 'hour', minute: 30 }).minute).toBe('30')
  })

  it('says what to fix for a time or minute that does not exist', () => {
    expect(ruleFromForm({ every: 'day', time: '25:00', minute: '0' })).toEqual({ problem: 'Pick a time such as 09:00.' })
    expect(ruleFromForm({ every: 'day', time: '', minute: '0' })).toEqual({ problem: 'Pick a time such as 09:00.' })
    expect(ruleFromForm({ every: 'hour', time: '09:00', minute: '60' })).toEqual({ problem: 'Pick a minute from 0 to 59.' })
    expect(ruleFromForm({ every: 'hour', time: '09:00', minute: '' })).toEqual({ problem: 'Pick a minute from 0 to 59.' })
  })
})
