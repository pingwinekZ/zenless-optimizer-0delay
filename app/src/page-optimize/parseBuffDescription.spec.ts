import { describe, expect, it } from 'vitest'
import { parseBuffDescription } from './parseBuffDescription'

const FROST_REINS_DESC =
  "· For Agents with Attack specialty, their ATK <color=#2BAD00>increases by 25%</color>. When their <color=#FFFFFF>Basic Attack</color>, <color=#FFFFFF>EX Special Attack</color>, or <color=#FFFFFF>Chain Attack</color> hits an enemy, it ignores <color=#2BAD00>30%</color> of the target's <color=#98EFF0>Ice RES</color> and <color=#FE437E>Ether RES</color>."

describe('parseBuffDescription', () => {
  it('parses ATK increase with Attack specialty', () => {
    const { bonusStats } = parseBuffDescription(FROST_REINS_DESC)
    expect(
      bonusStats.filter((s) => s.tag.q === 'atk_' && s.value === 25)
    ).toHaveLength(1)
    expect(bonusStats.find((s) => s.tag.q === 'atk_')).toMatchObject({
      specialty: 'attack',
    })
  })

  it("parses typed RES ignore against target's attributes", () => {
    const { bonusStats } = parseBuffDescription(FROST_REINS_DESC)
    const ignores = bonusStats.filter((s) => s.tag.q === 'resIgn_')
    expect(ignores).toHaveLength(6)
    const byAttr = (attr: string) =>
      ignores
        .filter((s) => s.tag.attribute === attr)
        .map((s) => s.tag.damageType1)
        .sort()
    expect(byAttr('ice')).toEqual(['basic', 'chain', 'exSpecial'])
    expect(byAttr('ether')).toEqual(['basic', 'chain', 'exSpecial'])
    for (const s of ignores) {
      expect(s).toMatchObject({ value: 30, specialty: 'attack' })
    }
  })

  it('parses "target\'s <Attribute> RES" ignore without damage types', () => {
    const desc =
      "· When an Agent with Attack specialty hits an enemy, their attacks ignore 20% of the target's Ice RES."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'ice' },
        value: 20,
      }),
    ])
  })

  it('parses "target\'s All-DMG RES" ignore', () => {
    const desc =
      "· When Agents with Rupture specialty hit enemies with attacks, ignore 20% of the target's All-DMG RES."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 20,
      }),
    ])
  })

  it('still parses enemy-owned typed ignores', () => {
    const desc =
      '· Basic Attack, EX Special Attack, and Ultimate ignore 10% of enemy Physical RES.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toHaveLength(3)
  })

  it('parses PEN Ratio increase from Sharp Rupture buff', () => {
    const desc =
      "· Agent PEN Ratio <color=#2BAD00>increases by 5%</color>. When an attack hits an enemy, it ignores <color=#2BAD00>15%</color> of the target's <color=#2EB6FF>Electric RES</color>.\n· After an Agent uses an <color=#FFFFFF>EX Special Attack</color> or <color=#FFFFFF>Special Attack</color>, Sharp DMG <color=#2BAD00>increases by 20%</color> and DEF <color=#2BAD00>increases by 10%</color> for 20s. Repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    const penRatio = bonusStats.find((s) => s.tag.q === 'pen_')
    expect(penRatio).toBeDefined()
    expect(penRatio?.value).toBe(5)
  })

  it('parses "N% more <Attribute> DMG" with attribute from Gleaming Frost buff', () => {
    const desc =
      '· Agents with the <color=#FFFFFF>Attack</color> specialty deal <color=#2BAD00>20%</color> more <color=#98EFF0>Ice DMG</color>.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'ice' },
        value: 20,
        specialty: 'attack',
      }),
    ])
  })

  it('parses Dead End Butcher zone buff (anomaly DMG up, takes-reduced skipped, daze dealt down)', () => {
    const desc =
      '· DMG dealt to boss enemies by Attribute Anomaly is increased by 50%. While Notorious - Dead End Butcher is in <color=#FFFFFF>Ether Enhanced</color> state, the DMG it takes is reduced by 15%, and the Daze value dealt by Agents to it is reduced by 30%. Triggering <color=#FFFFFF>Disorder</color> on Notorious - Dead End Butcher immediately forces it to exit the <color=#FFFFFF>Ether Enhanced</color> state.'
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 50,
      }),
    ])
    expect(enemyStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dazeRed_' },
        value: 30,
        conditional: true,
      }),
    ])
  })

  it('parses "take N% more <DamageType> DMG" with max-stack scaling', () => {
    const desc =
      '· When an Agent inflicts an Attribute Anomaly on an enemy, the target enemy gains 1 stack of Blight Mark of the corresponding attribute, lasting 30s and stacking up to 2 times. Repeated triggers of same-attribute Blight Mark reset its duration. · For every stack of Blight Mark inflicted, the enemies <color=#FFAF2C>take 8% more Attribute Anomaly DMG</color>.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 16,
      }),
    ])
  })

  it('parses "takes N% bonus Anomaly DMG" with same-sentence stack scaling', () => {
    const desc =
      '· When Miasmic Fiend is affected by <color=#FFAF2C>Attribute Anomaly</color>, it takes 8% bonus Anomaly DMG from Agents, stacking up to 6 times.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 48,
        conditional: true,
      }),
    ])
  })

  it('parses per-stack CRIT DMG with "up to a maximum of N stacks" cap and comma Decibels', () => {
    const desc =
      "· When dealing sufficient DMG to the boss enemy's legs, Impaired will be triggered. <color=#FFAF2C>Upon successfully breaking the boss enemy's legs</color>, the Agent restores <color=#FFAF2C>1,000 Decibels</color>, and the boss gains 1 stack of <color=#FFFFFF>Disintegration</color> for 20 seconds, up to a maximum of 4 stacks. When the Agent's attacks hit an enemy, for each stack of <color=#FFFFFF>Disintegration</color> the target has, CRIT DMG is <color=#FFAF2C>increased by 25%</color>."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'enerRegen_', qt: 'combat' },
          value: 1000,
        }),
        expect.objectContaining({
          tag: { q: 'crit_dmg_', qt: 'combat' },
          value: 100,
        }),
      ])
    )
  })

  it('parses enemy Anomaly Buildup RES increase as enemy stat', () => {
    const desc =
      '· When the Miasma Priest switches phase, their Anomaly Buildup RES increases by 10% and CRIT DMG taken increases by 30%.'
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    expect(enemyStats).toEqual([
      expect.objectContaining({ tag: { q: 'anomBuildupRes_' }, value: 10 }),
    ])
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'crit_dmg_', qt: 'combat' },
        value: 30,
      }),
    ])
  })

  it('parses Thrall Contract/Self-Sacrifice stacks as enemy stats with max-stack scaling', () => {
    const desc =
      "· When Sobek and The Thrall alternate turns, The Thrall gains 1 stack of Contract and Self-Sacrifice. Contract and Self-Sacrifice can stack up to 3 times. Each stack of Contract increases All-Attribute Anomaly Buildup RES by 15%, each stack of Self-Sacrifice reduces The Thrall's DEF by 8%. When The Thrall is Stunned, CRIT DMG taken increases by 50%."
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    expect(enemyStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tag: { q: 'anomBuildupRes_' }, value: 45 }),
        expect.objectContaining({ tag: { q: 'defRed_' }, value: 24 }),
      ])
    )
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'crit_dmg_', qt: 'combat' },
        value: 50,
        conditional: true,
      }),
    ])
  })

  it('strips <Term> tags without breaking parsing', () => {
    const desc =
      '· When a Boss accumulates 10 points of Dissonance, all Dissonance points are immediately removed and the Boss enters the Dissonant state. While in the Dissonant state, enemies take <color=#2BAD00>40% bonus Attribute Anomaly DMG</color> for 10s.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 40,
        conditional: true,
      }),
    ])
  })

  it('scopes a mid-sentence specialty to its own clause (Collapse buff)', () => {
    const desc =
      "· Agent <color=#FE437E>Ether DMG</color> and <color=#F0D12B>Physical DMG</color> <color=#2BAD00>increase by 25%</color>, and Daze dealt by Agents with the <color=#FFFFFF>Stun</color> specialty <color=#2BAD00>increases by 20%</color>.\n· After an Agent stuns an enemy, the enemy's Stun DMG Multiplier <color=#2BAD00>increases by 40%</color> and they recover from Stun <color=#2BAD00>15% slower</color> for 20s. Repeated triggers reset the duration."
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    // Ether/Physical DMG apply to every Agent; only the Daze clause is Stun-scoped
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'ether' },
        value: 25,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'physical' },
        value: 25,
      }),
      expect.objectContaining({
        tag: { q: 'dazeInc_', qt: 'combat' },
        value: 20,
        specialty: 'stun',
      }),
    ])
    expect(bonusStats[0].specialty).toBeUndefined()
    expect(bonusStats[1].specialty).toBeUndefined()
    expect(enemyStats).toEqual([
      expect.objectContaining({
        tag: { q: 'stun_' },
        value: 40,
        conditional: true,
      }),
    ])
  })

  it('treats "attacks ignore" as an untyped RES ignore (Ultimate Edge buff)', () => {
    const desc =
      '· Agent Sharp DMG increases by 15%, and their DEF increases by 15%.\n· After an Agent uses an EX Special Attack, Special Attack or Ultimate, attacks ignore 20% of enemy Electric RES on hit for 20s. Repeated triggers reset the duration.'
    const { bonusStats } = parseBuffDescription(desc)
    // The damage-type list qualifies the trigger, not the ignore itself
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'electric' },
        value: 20,
        conditional: true,
      }),
    ])
  })

  it('parses a shared "<Type> DMG and <Type> DMG" list (Frigidity buff)', () => {
    const desc =
      '· When an Agent triggers Abloom or Disorder on an enemy, Attribute Anomaly DMG and Disorder DMG dealt by the whole squad increase by 25%, and their Buildup Rate increases by 15% for 15s.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 25,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'disorder' },
        value: 25,
        conditional: true,
      }),
    ])
  })

  it('does not carry specialty into a new-subject sentence (Knife Edge buff)', () => {
    const desc =
      '· For Agents with the Stun specialty, Daze dealt by their EX Special Attack increases by 20%. After an Agent uses an EX Special Attack or Special Attack, Electric DMG and Wind DMG increase by 30% for 15s.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'dazeInc_')).toEqual([
      expect.objectContaining({ value: 20, specialty: 'stun' }),
    ])
    const dmgStats = bonusStats.filter((s) => s.tag.q === 'dmg_')
    expect(dmgStats.map((s) => s.tag.attribute).sort()).toEqual([
      'electric',
      'wind',
    ])
    for (const s of dmgStats) expect(s.specialty).toBeUndefined()
  })

  it('scales per-stack values by "gains N stacks" and "(max N stacks)" (Into Flames)', () => {
    const desc =
      '· After Scorched Horizon activates Gale Scorcher, they gain 5 stacks of Into Flames. Each stack of Into Flames increases DMG dealt by 10%. With Into Flames stacks, every time Scorched Horizon is inflicted with an Anomaly, one stack is lost, and subsequent Abloom DMG taken increases by 10% for 15s (max 3 stacks).'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat' },
        value: 50,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'abloom' },
        value: 30,
      }),
    ])
  })

  it('maps "N% bonus Sharp DMG" to sharp_dmg_ (Integrated - Girtablullu)', () => {
    const desc =
      '· While in the Dissonant state, enemies take 40% bonus Attribute Anomaly DMG and 75% bonus Sharp DMG for 10s.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 40,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 75,
        conditional: true,
      }),
    ])
  })

  it('scopes PEN Ratio to the listed hit types and drops one-time Energy', () => {
    const desc =
      "· Agent Sharp DMG increases by 20%. After defeating normal enemies, Agents with the Stun specialty restore 15 Energy.\n· When Agents' Basic Attack, Special Attack, and Ultimate hit enemies, PEN Ratio increases by 10%. If the enemy is Stunned, ignore 15% of their Electric RES."
    const { bonusStats } = parseBuffDescription(desc)
    const penStats = bonusStats.filter((s) => s.tag.q === 'pen_')
    expect(penStats.map((s) => s.tag.damageType1).sort()).toEqual([
      'basic',
      'special',
      'ult',
    ])
    for (const s of penStats)
      expect(s).toMatchObject({ value: 10, conditional: true })
    expect(bonusStats.filter((s) => s.tag.q === 'enerRegen_')).toEqual([])
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'sharp_dmg_', qt: 'combat' },
          value: 20,
        }),
        expect.objectContaining({
          tag: { q: 'resIgn_', qt: 'combat', attribute: 'electric' },
          value: 15,
          conditional: true,
        }),
      ])
    )
  })

  it('keeps Anomaly Proficiency next to a DMG clause (Blazing Radiance)', () => {
    const desc =
      "· <color=#FFFFFF>Anomaly</color> specialty Agents' ATK <color=#2BAD00>increases by 10%</color>, and <color=#FF5521>Fire Anomaly Buildup Rate</color> <color=#2BAD00>increases by 10%</color>.\n· When an Agent deals <color=#FFFFFF>Attribute Anomaly</color> DMG and triggers a critical hit, the whole squad's Anomaly Proficiency <color=#2BAD00>increases by 30</color> and Attribute Anomaly DMG <color=#2BAD00>increases by 10%</color> for 15s; repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'atk_', qt: 'combat' },
          value: 10,
          specialty: 'anomaly',
        }),
        expect.objectContaining({
          tag: { q: 'anomProf', qt: 'combat' },
          value: 30,
          conditional: true,
        }),
        expect.objectContaining({
          tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
          value: 10,
          conditional: true,
        }),
      ])
    )
    // The DMG pre-pass used to swallow the Proficiency clause and keep only
    // the DMG half of the sentence.
    expect(bonusStats.filter((s) => s.tag.q === 'anomProf')).toHaveLength(1)
    // Anomaly Buildup Rate buffs are intentionally not parsed.
    expect(bonusStats.filter((s) => s.tag.q === 'anomMas_')).toEqual([])
  })

  it('does not parse Anomaly Buildup Rate / Anomaly Buildup buffs', () => {
    const desc =
      '· Agent Ether Anomaly Buildup Rate and Physical Anomaly Buildup Rate increase by 25%.\n· While Corruptive Barrier is active, Anomaly DMG dealt by Agents is increased by 50%, and Anomaly Buildup is increased by 30%.'
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 50,
      }),
    ])
    expect(enemyStats).toEqual([])
  })

  it('scopes a multi-attribute stat list to each Attribute (Wind and Ice CRIT DMG)', () => {
    const desc =
      "· While the Boss is Stunned, <color=#FFAF2C>Sharp DMG</color> dealt by the whole squad's Agents increases by 60%, <color=#A6C5FD>Wind</color> and <color=#98EFF0>Ice</color> CRIT DMG dealt increases by 80% and ignores 40% of the Boss's DEF."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'crit_dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'crit_dmg_', qt: 'combat', attribute: 'wind' },
        value: 80,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'crit_dmg_', qt: 'combat', attribute: 'ice' },
        value: 80,
        conditional: true,
      }),
    ])
  })

  it('scopes a single-attribute stat to its Attribute (Storm Tribulation)', () => {
    const desc =
      "· Agents' <color=#A6C5FD>Wind DMG</color> increases by 40%, and <color=#A6C5FD>Wind CRIT DMG</color> increases by 40%.\n· <color=#FFFFFF>Attack</color> specialty Agents' ATK increases by 25%, and Basic Attack DMG increases by 40%."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'dmg_', qt: 'combat', attribute: 'wind' },
          value: 40,
        }),
        expect.objectContaining({
          tag: { q: 'crit_dmg_', qt: 'combat', attribute: 'wind' },
          value: 40,
        }),
      ])
    )
  })

  it('applies "X or Y specialty" stats to both specialties (Corroding Edge)', () => {
    const desc =
      "· Agents' <color=#2EB6FF>Electric DMG</color> <color=#2BAD00>increases by 30%</color>, Sharp DMG <color=#2BAD00>increases by 10%</color>.\n· <color=#FFFFFF>Attack</color> or <color=#FFFFFF>Armorer</color> specialty Agents' PEN Ratio <color=#2BAD00>increases by 20%</color>, and DMG dealt by <color=#FFFFFF>Special Attack</color> and <color=#FFFFFF>EX Special Attack</color> <color=#2BAD00>increases by 30%</color>."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'pen_')).toEqual([
      expect.objectContaining({
        tag: { q: 'pen_', qt: 'combat' },
        value: 20,
        specialty: 'attack',
      }),
      expect.objectContaining({
        tag: { q: 'pen_', qt: 'combat' },
        value: 20,
        specialty: 'armorer',
      }),
    ])
    // Only the damage-type-qualified entries: the bullet's "Electric DMG"
    // buff is a separate Attribute-scoped stat with no specialty.
    const specialDmg = bonusStats.filter(
      (s) => s.tag.q === 'dmg_' && s.tag.damageType1
    )
    expect(specialDmg.map((s) => s.specialty).sort()).toEqual([
      'armorer',
      'armorer',
      'attack',
      'attack',
    ])
  })

  it('parses "ignores N% of the Boss\'s DEF" as DEF ignore, not a DEF buff', () => {
    const desc =
      "· After Shutdown against a Boss enemy's Control Skill, <color=#FFAF2C>Daze</color> dealt by the whole squad's Agents increases by 15%, <color=#FFAF2C>DEF</color> increases by 30%.\n· While the Boss is Stunned, <color=#FFAF2C>Sharp DMG</color> dealt by the whole squad's Agents increases by 60%, <color=#A6C5FD>Wind</color> and <color=#98EFF0>Ice</color> CRIT DMG dealt increases by 80% and ignores 40% of the Boss's DEF."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'defIgn_', qt: 'combat' },
          value: 40,
          conditional: true,
        }),
      ])
    )
    expect(bonusStats.filter((s) => s.tag.q === 'def_')).toEqual([
      expect.objectContaining({ value: 30 }),
    ])
  })

  it('parses "the enemy\'s <Attribute> RES reduces by N%" (Tempest Flames)', () => {
    const desc =
      "· <color=#FFFFFF>Attack</color> specialty Agents' ATK increases by 35%, and <color=#A6C5FD>Wind DMG</color> increases by 20%.\n· When an Agent's <color=#FFFFFF>Ultimate</color> hits an enemy, the enemy's <color=#A6C5FD>Wind RES</color> reduces by 15% for 30s; repeated triggers reset the duration."
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: { q: 'atk_', qt: 'combat' },
          value: 35,
          specialty: 'attack',
        }),
      ])
    )
    expect(enemyStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resRed_', attribute: 'wind' },
        value: 15,
        conditional: true,
      }),
    ])
  })

  it('does not scope a whole-squad buff to the specialty that triggers it (Blazing Nightfire)', () => {
    const desc =
      "· Agents with the <color=#FFFFFF>Anomaly</color> specialty that deal <color=#FFFFFF>Attribute Anomaly</color> DMG and trigger a CRIT increase the whole squad's ATK by 10% and Attribute Anomaly DMG by 20% for 15s; repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'atk_', qt: 'combat' },
        value: 10,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 20,
      }),
    ])
    for (const s of bonusStats) expect(s.specialty).toBeUndefined()
  })

  it('uses the higher split value without squad-count gating (Turbulent Resonance)', () => {
    const desc =
      '· If there are 2/3 Agents with the Anomaly specialty in the squad, Attribute Anomaly DMG dealt by Agents increases by 10%/60%, and the whole squad initially gains 500/1,500 Decibels upon entering combat.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 60,
        conditional: true,
      }),
    ])
  })

  it('parses "<Attribute> DMG RES" as a typed RES ignore (Rending Gale)', () => {
    const desc =
      "· <color=#FFFFFF>Attack</color> specialty Agents' <color=#A6C5FD>Wind DMG</color> increases by 30% and CRIT DMG increases by 40%.\n· After an Agent uses <color=#FFFFFF>EX Special Attack</color>, attacks ignore 20% of the enemy's <color=#A6C5FD>Wind DMG RES</color> on hit for 15s; repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'wind' },
        value: 20,
        conditional: true,
      }),
    ])
    // The ignored RES must not also be read as a plain damage buff.
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'wind' },
        value: 30,
      }),
    ])
  })

  it('scopes each entry of a shared "<Attribute> DMG RES" list (Thunderfire Starburn)', () => {
    const desc =
      "· <color=#FFFFFF>Armorer</color> specialty Agents' DEF increases by 15%, and Sharp DMG increases by 15%.\n· When an Agent's attack hits an enemy, it ignores 10% of the enemy's <color=#FF5521>Fire DMG RES</color> and <color=#2EB6FF>Electric DMG RES</color>."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'fire' },
        value: 10,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'electric' },
        value: 10,
        conditional: true,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([])
  })

  it('keeps an All-Attribute ignore untyped next to a typed one (Straight Breach)', () => {
    const desc =
      "· Agent DEF increases by 20%, and Sharp DMG increases by 10%.\n· When an <color=#FFFFFF>Armorer</color> specialty Agent hits an enemy, the attack ignores 15% of the enemy's All-Attribute DMG RES and 15% of their <color=#FF5521>Fire DMG RES</color>. After <color=#FFFFFF>Defensive Assist</color> hits an enemy, it also builds up 5% Daze on the target."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'def_', qt: 'combat' },
        value: 20,
      }),
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 10,
      }),
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 15,
        conditional: true,
        specialty: 'armorer',
      }),
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'fire' },
        value: 15,
        conditional: true,
        specialty: 'armorer',
      }),
    ])
  })

  it('does not scope a whole-squad RES ignore to the trigger specialty (Peak)', () => {
    const desc =
      "· When a <color=#FFFFFF>Defense</color> specialty Agent is in the squad, the whole squad's DEF <color=#2BAD00>increases by 10%</color>, and attacks ignore <color=#2BAD00>10%</color> of enemy <color=#FF5521>Fire DMG RES</color> on hit. This effect cannot stack.\n· After an <color=#FFFFFF>Armorer</color> specialty Agent triggers a critical hit, they restore <color=#2BAD00>300 Decibels</color>, and their Sharp DMG <color=#2BAD00>increases by 10%</color> for 15s. Repeated triggers reset the duration. The Decibel recovery effect can trigger once every 15s."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'fire' },
        value: 10,
        conditional: true,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')[0].specialty).toBe(
      undefined
    )
    expect(
      bonusStats.find((s) => s.tag.q === 'def_')?.specialty
    ).toBeUndefined()
    // "their Sharp DMG" belongs to the Armorer agent that triggered it.
    expect(bonusStats.filter((s) => s.tag.q === 'sharp_dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 10,
        conditional: true,
        specialty: 'armorer',
      }),
    ])
  })

  it('applies the "N stacks max" cap and drops "takes N% less DMG" (Fractured Core)', () => {
    const desc =
      "· Using Defensive Assist to break the Boss's enhanced part or stunning its split clones grants 1 stack of Fractured Core. Each stack increases the Boss's <color=#2BAD00>Stun DMG Multiplier by 10%</color> and grants the whole squad <color=#2BAD00>15% bonus Sharp DMG</color>. 2 stacks max.\nThe Boss takes <color=#2BAD00>40% less Anomaly DMG</color>."
    const { bonusStats, enemyStats } = parseBuffDescription(desc)
    // The "2 stacks max" cap is stated in a later sentence, and the enemy
    // taking less damage is not a player buff.
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 30,
      }),
    ])
    expect(enemyStats).toEqual([
      expect.objectContaining({ tag: { q: 'stun_' }, value: 20 }),
    ])

    // A cap inside the effect's own sentence is applied as well.
    expect(
      parseBuffDescription(
        "· Each stack increases the Boss's Stun DMG Multiplier by 10%, 2 stacks max."
      ).enemyStats
    ).toEqual([expect.objectContaining({ tag: { q: 'stun_' }, value: 20 })])
  })

  it('drops "DMG taken by <part>" instead of reading it as a DMG buff (Blight Mark)', () => {
    const desc =
      "· When an Agent inflicts an <color=#FFFFFF>Attribute Anomaly</color> on an enemy, the target enemy gains 1 stack of <color=#FFFFFF>Blight Mark</color> of the corresponding attribute for 10s. <color=#FFFFFF>Blight Mark</color> can stack up to 3 times, and repeated triggers of the same attribute's <color=#FFFFFF>Blight Mark</color> reset the duration.\n· For each stack of <color=#FFFFFF>Blight Mark</color> an enemy has, Attribute Anomaly DMG they take <color=#2BAD00> increases by 10%</color>, and DMG taken by <Term:2000001>Corruptive Barrier</Term> <color=#2BAD00> increases by 25%</color>.\n· When an enemy's Gash is removed upon <color=#FFFFFF>Maim</color> finalization, Sharp DMG dealt by the whole squad <color=#2BAD00> increases by 40%</color>, and DMG taken by <Term:2000001>Corruptive Barrier</Term> <color=#2BAD00> increases by 25%</color>, stacking up to 2 times and lasting 60s. Repeated triggers reset the duration.\n· When <color=#FFFFFF>Impaired</color> or <color=#FFFFFF>Shutdown</color> is inflicted on an enemy, the whole squad's Anomaly Proficiency <color=#2BAD00>increases by 40</color> and Laceration DMG <color=#2BAD00> increases by 15%</color> for 15s. Repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 30,
      }),
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 80,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'anomProf', qt: 'combat' },
        value: 40,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'laceration_dmg_', qt: 'combat' },
        value: 15,
        conditional: true,
      }),
    ])
  })

  it('parses decimal values (Temper)', () => {
    const desc =
      "· <color=#FFFFFF>Armorer</color> specialty Agents' DEF <color=#2BAD00>increases by 7.5%</color>, and their <color=#FF5521>Fire DMG</color> <color=#2BAD00>increases by 35%</color>.\n· When an Agent triggers a critical hit, Laceration DMG <color=#2BAD00>increases by 10%</color> for 5s. Repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.find((s) => s.tag.q === 'def_')).toMatchObject({
      value: 7.5,
      specialty: 'armorer',
    })
    expect(bonusStats.find((s) => s.tag.q === 'dmg_')).toMatchObject({
      tag: { q: 'dmg_', qt: 'combat', attribute: 'fire' },
      value: 35,
      specialty: 'armorer',
    })
  })

  it('parses "N% <Attribute> DMG" with its Attribute (Pierce)', () => {
    const desc =
      '· <color=#FFFFFF>Armorer</color> specialty Agents gain <color=#2BAD00>20%</color> <color=#FF5521>Fire DMG</color> and <color=#2BAD00>20%</color> Sharp DMG. After an attack hits an enemy, it increases their Stun DMG Multiplier by <color=#2BAD00>15%</color> for 10s. Repeated triggers reset the duration, and this effect cannot stack.\n· When an Agent triggers <color=#FFFFFF>Maim</color>, they restore <color=#2BAD00>300 Decibels</color>. This effect can trigger once every 10s.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(
      bonusStats.filter((s) => s.tag.q === 'dmg_' || s.tag.q === 'sharp_dmg_')
    ).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'fire' },
        value: 20,
        specialty: 'armorer',
      }),
      expect.objectContaining({
        tag: { q: 'sharp_dmg_', qt: 'combat' },
        value: 20,
        specialty: 'armorer',
      }),
    ])
  })

  it('parses "reduces by" enemy stat shreds (Ionize)', () => {
    const desc =
      "· <color=#FFFFFF>Anomaly</color> specialty Agents deal <color=#2BAD00>10% more</color> Attribute Anomaly DMG and <color=#2BAD00>30% more</color> <color=#FFFFFF>Disorder</color> DMG.\n· When an Agent inflicts <color=#2EB6FF>Electric Anomaly</color> on an enemy, the enemy's DEF <color=#2BAD00>reduces by 25%</color> and All-Attribute DMG RES <color=#2BAD00>reduces by 10%</color> for 15s. Repeated triggers reset the duration."
    const { enemyStats } = parseBuffDescription(desc)
    expect(enemyStats).toEqual([
      expect.objectContaining({ tag: { q: 'defRed_' }, value: 25 }),
      expect.objectContaining({ tag: { q: 'resRed_' }, value: 10 }),
    ])
  })

  it('keeps every Attribute of a shared list after an earlier increase (Encircle)', () => {
    const desc =
      "· <color=#FFFFFF>Anomaly</color> specialty Agents' ATK <color=#2BAD00>increases by 15%</color>, and their <color=#98EFF0>Ice DMG</color> as well as <color=#FE437E>Ether DMG</color> <color=#2BAD00>increase by 30%</color>.\n· <color=#FFFFFF>Anomaly</color> specialty Agents' <color=#FFFFFF>Disorder</color> DMG <color=#2BAD00>increases by 35%</color>, and their <color=#FFFFFF>Abloom</color> DMG <color=#2BAD00>increases by 20%</color>."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.find((s) => s.tag.q === 'atk_')).toMatchObject({
      value: 15,
      specialty: 'anomaly',
    })
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'ice' },
        value: 30,
        specialty: 'anomaly',
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'ether' },
        value: 30,
        specialty: 'anomaly',
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'disorder' },
        value: 35,
        specialty: 'anomaly',
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'abloom' },
        value: 20,
        specialty: 'anomaly',
      }),
    ])
  })

  it('parses per-stack "<Type> DMG taken by N%" with decimals (Girtablullu)', () => {
    const desc =
      "· Whenever an Agent inflicts an Anomaly on the Boss, they apply 1 stack of Shadow to it. Each stack of Shadow increases the Boss's <color=#2BAD00>Anomaly DMG taken by 7.5%</color> and additionally increases its Vortex DMG taken <color=#2BAD00>by 5%</color> for <color=#2BAD00>10s</color>. Shadow can stack up to <color=#2BAD00>3 times</color>. The duration of each stack is calculated separately."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 22.5,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'vortex' },
        value: 15,
      }),
    ])
  })

  it('keeps the specialty for clauses before a whole-squad clause (Fiery Purgatory)', () => {
    const desc =
      '· Agent <color=#FF5521>Fire DMG</color> increases by 30%.\n· After an <color=#FFFFFF>Armorer</color> specialty Agent uses <color=#FFFFFF>EX Special Attack</color>, their DEF increases by 10%, Sharp DMG increases by 20%, and Daze dealt by the whole squad increases by 20% for 15s. Repeated triggers reset the duration.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.find((s) => s.tag.q === 'def_')).toMatchObject({
      value: 10,
      conditional: true,
      specialty: 'armorer',
    })
    expect(bonusStats.find((s) => s.tag.q === 'sharp_dmg_')).toMatchObject({
      value: 20,
      conditional: true,
      specialty: 'armorer',
    })
    // "Daze dealt by the whole squad" is not the Armorer agent's own buff.
    expect(bonusStats.find((s) => s.tag.q === 'dazeInc_')?.specialty).toBe(
      undefined
    )
  })

  it('keeps Basic Attack DMG typed after an ignore clause (Gale-Riding Breakthrough)', () => {
    const desc =
      "· <color=#FFFFFF>Attack</color> specialty Agents' <color=#A6C5FD>Wind DMG</color> increases by 30%, and their ATK increases by 10%.\n· After an Agent uses <color=#FFFFFF>EX Special Attack</color>, attacks ignore 20% of the enemy's <color=#A6C5FD>Wind DMG RES</color> on hit, and <color=#FFFFFF>Basic Attack</color> DMG increases by 40%, lasting 15s. Repeated triggers reset the duration."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'wind' },
        value: 20,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', attribute: 'wind' },
        value: 30,
        specialty: 'attack',
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'basic' },
        value: 40,
        conditional: true,
      }),
    ])
  })

  it('does not scope a whole-squad buff split across clauses (Blazing Descent)', () => {
    const desc =
      '· When an Anomaly specialty Agent deals Attribute Anomaly DMG and triggers a critical hit, Attribute Anomaly DMG dealt by the whole squad increases by 20%, and Fire Attribute Anomaly DMG increases by 10% for 15s; repeated triggers reset the duration.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 20,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 10,
        conditional: true,
      }),
    ])
    // The whole-squad qualifier makes this the squad's buff, not the Anomaly
    // trigger Agent's.
    for (const s of bonusStats) expect(s.specialty).toBeUndefined()
  })

  it('keeps a whole-squad qualifier when the clause that carries it is consumed (Shutdown)', () => {
    const desc =
      "When an Agent lands Shutdown on an enemy, the enemy's All-Attribute DMG RES decreases by 10%, Agents with Attack specialty gain 20% bonus ATK, 25% bonus PEN Ratio, and their Ice and Ether CRIT DMG increases by 60%. \nUpon triggering a special stagger, the whole squad's Anomaly Proficiency increases by 40 pts and their Anomaly DMG increases by 30%."
    const { bonusStats } = parseBuffDescription(desc)
    expect(
      bonusStats.filter((s) => s.tag.q === 'anomProf' || s.tag.q === 'dmg_')
    ).toEqual([
      expect.objectContaining({
        tag: { q: 'anomProf', qt: 'combat' },
        value: 40,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'anomaly' },
        value: 30,
        conditional: true,
      }),
    ])
    for (const s of bonusStats)
      if (s.tag.q === 'anomProf' || s.tag.q === 'dmg_')
        expect(s.specialty).toBeUndefined()
  })

  it('reads an unattributed ignore tail as a DEF ignore (Focus Energy)', () => {
    const desc =
      '· When in Ether Veil, Agent attacks that hit enemies ignore 10% of Physical DMG RES and 15% of DEF.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'physical' },
        value: 10,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'defIgn_', qt: 'combat' },
        value: 15,
        conditional: true,
      }),
    ])
  })

  it('reads an unattributed All-DMG RES tail as a RES ignore', () => {
    const desc =
      "· When an Agent hits an enemy, they ignore 15% of the enemy's Fire DMG RES and 10% of their All-DMG RES."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat', attribute: 'fire' },
        value: 15,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 10,
        conditional: true,
      }),
    ])
  })

  it('reads a possessorless "ignore N% of DMG RES" as a RES ignore (Sonata)', () => {
    const desc = '· Agent attacks ignore 20% of DMG RES.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 20,
      }),
    ])
  })

  it('reads a possessorless All-Attribute ignore and scales its stacks (Sever Pulse)', () => {
    const desc =
      "· Agent Ultimate DMG increases by 30%, and when Agents Stun enemies, their Stun DMG Multiplier increases by 50%.\n· After Agents with the Stun specialty use EX Special Attack, when any squad member's attacks hit enemies, ignore 7% All-Attribute DMG RES for 30s, stacking up to 3 times, and the duration of each stack is calculated separately."
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 21,
        conditional: true,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([
      expect.objectContaining({
        tag: { q: 'dmg_', qt: 'combat', damageType1: 'ult' },
        value: 30,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'def_')).toEqual([])
  })

  it('keeps both split values of a possessorless ignore (Shiyu squad-count)', () => {
    const desc =
      '· When there are 1/2 Agents with Attack specialty in the squad, Agents ignore 5%/15% of All-DMG RES when hitting enemies.'
    const { bonusStats } = parseBuffDescription(desc)
    expect(bonusStats.filter((s) => s.tag.q === 'resIgn_')).toEqual([
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 5,
        conditional: true,
      }),
      expect.objectContaining({
        tag: { q: 'resIgn_', qt: 'combat' },
        value: 15,
        conditional: true,
      }),
    ])
    expect(bonusStats.filter((s) => s.tag.q === 'dmg_')).toEqual([])
  })

  it('accepts a decimal enemy RES reduction', () => {
    const { enemyStats } = parseBuffDescription(
      '· All-Attribute DMG RES is reduced by 7.5%.'
    )
    expect(enemyStats).toEqual([
      expect.objectContaining({ tag: { q: 'resRed_' }, value: 7.5 }),
    ])
  })
})
