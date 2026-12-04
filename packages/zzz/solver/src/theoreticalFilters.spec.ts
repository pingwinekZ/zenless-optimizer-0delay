import { describe, expect, it } from 'vitest'
import { theoreticalMaxFilterIssue } from './theoreticalFilters'

describe('theoreticalMaxFilterIssue', () => {
  it('requires exactly one 4-piece set', () => {
    expect(theoreticalMaxFilterIssue([], [])).toBe('needs4p')
    expect(theoreticalMaxFilterIssue(['ChaosJazz'], [])).toBe('needs4p')
    expect(
      theoreticalMaxFilterIssue(
        ['ChaosJazz'],
        ['FeatheredFate', 'WoodpeckerElectro']
      )
    ).toBe('needs4p')
  })

  it('requires at least one 2-piece set', () => {
    expect(theoreticalMaxFilterIssue([], ['FeatheredFate'])).toBe('needs2p')
  })

  it('accepts one 4-piece set and any number of 2-piece sets', () => {
    expect(
      theoreticalMaxFilterIssue(['ChaosJazz'], ['FeatheredFate'])
    ).toBeNull()
    expect(
      theoreticalMaxFilterIssue(
        ['ChaosJazz', 'FreedomBlues'],
        ['FeatheredFate']
      )
    ).toBeNull()
  })

  it('treats undefined filters as missing', () => {
    expect(theoreticalMaxFilterIssue(undefined, undefined)).toBe('needs4p')
    expect(theoreticalMaxFilterIssue(undefined, ['FeatheredFate'])).toBe(
      'needs2p'
    )
  })
})
