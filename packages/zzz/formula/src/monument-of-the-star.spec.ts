import { compileTagMapValues, read } from '@zenless-optimizer/pando/engine'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { describe, expect, it } from 'vitest'
import {
  charTagMapNodeEntries,
  discTagMapNodeEntries,
  own,
  ownBuff,
  Sunbringer,
  teamData,
  withMember,
} from '.'
import { Calculator } from './calculator'
import { data, keys, values } from './data'
import type { TagMapNodeEntries } from './data/util'
import { enemy, enemyDebuff } from './data/util'

/**
 * Armorer skills deal Sharp DMG ("All DMG dealt by Sunbringer's skills is
 * Sharp DMG"), but their hits keep the move type in `damageType1`. Sharp is
 * carried as `damageType2` so damage-type-scoped Sharp effects reach those
 * hits — e.g. Monument of the Star's 4-set "Fire Sharp DMG ignores 20% DEF".
 */
Object.assign(values, compileTagMapValues(keys, data))

const charKey: CharacterKey = 'Sunbringer'

function setupCalc(setCount: 2 | 4, sharpDefIgn = false): Calculator {
  const entries: TagMapNodeEntries = [
    ...teamData([charKey]),
    ...withMember(
      charKey,
      ...charTagMapNodeEntries({
        level: 60,
        promotion: 5,
        key: charKey,
        mindscape: 0,
        basic: 11,
        dodge: 11,
        special: 11,
        chain: 11,
        assist: 11,
        core: 6,
      }),
      ...discTagMapNodeEntries({}, { MonumentOfTheStar: setCount }),
      // Injected alone (no 4-set CRIT Rate) to isolate the DEF ignore.
      ...(sharpDefIgn
        ? ownBuff.combat.defIgn_.fire.addWithDmgType('sharp', 0.2)
        : []),
      ownBuff.common.count.withSpecialty('armorer').add(1)
    ),
    own.common.critMode.add('avg'),
    enemy.common.def.add(953),
    enemy.common.lvl.add(100),
    enemy.common.res_.fire.add(0.1),
    enemyDebuff.common.stun_.add(1.5),
    enemyDebuff.common.unstun_.add(1),
  ]
  return new Calculator(
    keys,
    values,
    compileTagMapValues(keys, entries)
  ).withTag({ src: charKey, dst: charKey })
}

const val = (calc: Calculator, tag: unknown) =>
  calc.compute(read(tag as never)).val as number

describe('Armorer Sharp DMG', () => {
  const hit = Sunbringer.formulas.BasicAttackThornbreak_0_dmg.tag
  const sharpInst = Sunbringer.formulas.sharpDmgInst.tag

  it('tags skill hits with the move type and Sharp', () => {
    expect(hit.damageType1).toBe('basic')
    expect(hit.damageType2).toBe('sharp')
  })

  it('applies Fire Sharp DEF ignore to skill hits', () => {
    const base = setupCalc(2)
    const withDefIgn = setupCalc(2, true)
    const fourSet = setupCalc(4)

    const baseHit = val(base, hit)
    const defIgnHit = val(withDefIgn, hit)
    expect(defIgnHit).toBeGreaterThan(baseHit)
    // 4-set also grants CRIT Rate, so it is higher still
    expect(val(fourSet, hit)).toBeGreaterThan(defIgnHit)
  })

  it('does not apply the DEF ignore twice to the Sharp DMG instance', () => {
    const base = setupCalc(2)
    const withDefIgn = setupCalc(2, true)
    const hitRatio = val(withDefIgn, hit) / val(base, hit)
    const instRatio = val(withDefIgn, sharpInst) / val(base, sharpInst)
    expect(instRatio).toBeCloseTo(hitRatio, 6)
  })
})
