import { expect, test } from 'vitest'
import { extractCharPassiveFields } from './characterConditionalsUtils'

test('tmp kafka passive descriptions', () => {
  const passives = extractCharPassiveFields('Kafka', undefined, 6)!
  for (const p of passives) {
    const d = p.description as any
    console.log(
      p.sectionKey,
      '| title:',
      p.groupTitle,
      '| desc type:',
      d?.type?.name ?? typeof d,
      '| props:',
      JSON.stringify(d?.props)
    )
  }
  expect(true).toBe(true)
})
