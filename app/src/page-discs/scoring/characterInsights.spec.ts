import { createTestDBStorage } from '@zenless-optimizer/common/database'
import type {
  DiscRarityKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscRarityKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
} from '@zenless-optimizer/zzz/consts'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import type { IDisc } from '@zenless-optimizer/zzz/zood'
import {
  computeCharacterInsights,
  createTriageScorer,
} from './characterInsights'
import { computeCurrentScore } from './currentScore'
import { computeMaxPotential } from './potentialScore'
import {
  getMergedEffectiveStats,
  getMergedSubstatWeights,
} from './statWeightUtils'

describe('characterInsights', () => {
  const database = new ZzzDatabase(1, createTestDBStorage('zzz'))
  const subs: DiscSubStatKey[] = [
    'atk_',
    'crit_',
    'crit_dmg_',
    'pen_',
    'hp_',
    'def_',
  ]
  const discs: IDisc[] = []
  let n = 0
  for (const rarity of allDiscRarityKeys)
    for (const level of [0, 3, 7, 12, 15]) {
      if (level > (rarity === 'S' ? 15 : rarity === 'A' ? 12 : 9)) continue
      for (const count of [0, 1, 3, 4]) {
        discs.push({
          id: `disc_${n++}`,
          setKey: allDiscSetKeys[n % allDiscSetKeys.length],
          slotKey: allDiscSlotKeys[n % allDiscSlotKeys.length],
          rarity: rarity as DiscRarityKey,
          level,
          mainStatKey: 'hp',
          substats: subs.slice(0, count).map((key, i) => ({
            key,
            upgrades: (n + i) % 5,
          })),
          location: '',
          lock: false,
          trash: false,
        })
      }
    }

  it('matches the direct scoring functions for every character', () => {
    for (const disc of discs) {
      const insights = computeCharacterInsights(disc, database)
      expect(insights).toHaveLength(allCharacterKeys.length)
      for (const insight of insights) {
        const effectiveStats = getMergedEffectiveStats(
          insight.characterKey,
          database
        )
        const weights = getMergedSubstatWeights(insight.characterKey, database)
        expect(insight.currentScore).toBe(
          computeCurrentScore(disc, effectiveStats, weights)
        )
        expect(insight.maxPotential).toBe(
          computeMaxPotential(disc, effectiveStats, weights)
        )
      }
    }
  })

  it('triage summary matches best insight', () => {
    const scorer = createTriageScorer(database)
    for (const disc of discs) {
      const insights = computeCharacterInsights(disc, database)
      let best = insights[0]
      let bestCurrent = 0
      for (const insight of insights) {
        if (insight.currentScore > bestCurrent)
          bestCurrent = insight.currentScore
        if (best && insight.maxPotential > best.maxPotential) best = insight
      }
      expect(scorer(disc)).toEqual({
        bestCharacterKey: best?.characterKey,
        bestMaxPotential: best?.maxPotential ?? 0,
        bestCurrentScore: bestCurrent,
      })
    }
  })
})
