import type { AttributeKey, SpecialityKey } from '@zenless-optimizer/zzz/consts'
import {
  type BonusStatTag,
  bonusStatAttributeStats,
  bonusStatDmgTypeIncStats,
  type EnemyStatsTag,
} from '@zenless-optimizer/zzz/db'

// Enemy stat keys that should be routed to enemyStats instead of bonusStats
const enemyStatKeys = new Set([
  'defRed_',
  'res_',
  'resRed_',
  'stun_',
  'unstun_',
  'anomBuildupRes_',
  'dazeRes_',
  'dazeInc_',
  'dazeRed_',
])

export type BuffBonusStat = {
  tag: BonusStatTag
  value: number
  specialty?: SpecialityKey
  conditional?: boolean
}
export type BuffEnemyStat = {
  tag: EnemyStatsTag
  value: number
  specialty?: SpecialityKey
  conditional?: boolean
}
export type BuffConfig = {
  bonusStats: BuffBonusStat[]
  enemyStats: BuffEnemyStat[]
}

// Maps text keywords → BonusStatKey
const statKeywords: Record<string, string> = {
  ATK: 'atk_',
  'CRIT Rate': 'crit_',
  'CRIT DMG': 'crit_dmg_',
  HP: 'hp_',
  'Max HP': 'hp_',
  DEF: 'def_',
  'Sheer DMG': 'sheer_dmg_',
  'PEN Ratio': 'pen_',
  'Sharp DMG': 'sharp_dmg_',
  'Laceration DMG': 'laceration_dmg_',
  Laceration: 'laceration_dmg_',
  'Anomaly Proficiency': 'anomProf',
  Impact: 'impact_',
  'Daze dealt': 'dazeInc_',
  Daze: 'dazeInc_',
  'Anomaly Buildup': 'anomMas_',
  DMG: 'dmg_',
  'Chain Attack DMG': 'dmg_',
  'Chain Attacks DMG': 'dmg_',
  'Ultimate DMG': 'dmg_',
  'EX Special Attack DMG': 'dmg_',
  'Basic Attack DMG': 'dmg_',
  'Dodge Counter DMG': 'dmg_',
  'Dash Attack DMG': 'dmg_',
  'Quick Assist DMG': 'dmg_',
  'Aftershock DMG': 'dmg_',
  'Abloom DMG': 'dmg_',
  'Disorder DMG': 'dmg_',
  'Vortex DMG': 'dmg_',
  'Attribute Anomaly DMG': 'dmg_',
  'Stun DMG Multiplier': 'stun_',
  'initial Energy': 'enerRegen_',
}

// Stats that use percentage values
const percentageStats = new Set([
  'atk_',
  'crit_',
  'crit_dmg_',
  'hp_',
  'def_',
  'dmg_',
  'sheer_dmg_',
  'pen_',
  'sharp_dmg_',
  'laceration_dmg_',
  'impact_',
  'dazeInc_',
  'anomMas_',
  'enerRegen_',
  'stun_',
  'defIgn_',
  'resIgn_',
])

// Text keywords → AttributeKey
const attributeKeywords: Record<string, AttributeKey> = {
  Ice: 'ice',
  Fire: 'fire',
  Electric: 'electric',
  Ether: 'ether',
  Physical: 'physical',
  Wind: 'wind',
}

// Text keywords → BonusStatDamageType
const damageTypeKeywords: Record<string, string> = {
  'Basic Attack': 'basic',
  'Dash Attack': 'dash',
  'Dodge Counter': 'dodgeCounter',
  'Special Attack': 'special',
  'EX Special Attack': 'exSpecial',
  'Chain Attack': 'chain',
  Ultimate: 'ult',
  'Quick Assist': 'quickAssist',
  Aftershock: 'aftershock',
  Disorder: 'disorder',
  Abloom: 'abloom',
  Vortex: 'vortex',
  'Attribute Anomaly': 'anomaly',
}

// Specialty text → SpecialityKey
const specialtyKeywords: Record<string, SpecialityKey> = {
  Attack: 'attack',
  Stun: 'stun',
  Anomaly: 'anomaly',
  Support: 'support',
  Defense: 'defense',
  Rupture: 'rupture',
  Armorer: 'armorer',
}

function matchAttribute(text: string): AttributeKey | undefined {
  for (const [kw, key] of Object.entries(attributeKeywords)) {
    if (text.includes(kw)) return key
  }
  return undefined
}

function matchDamageType(text: string): string | undefined {
  // Sort by key length descending so "EX Special Attack" matches before "Special Attack"
  const sorted = Object.entries(damageTypeKeywords).sort(
    (a, b) => b[0].length - a[0].length
  )
  for (const [kw, key] of sorted) {
    if (text.includes(kw)) return key
  }
  return undefined
}

/**
 * Match a single-word qualifier immediately before "DMG"
 * (e.g. "Anomaly" in "8% bonus Anomaly DMG").
 * Falls back to bare "Anomaly" → anomaly, which has no
 * "Attribute Anomaly" multi-word form to match on.
 */
function matchQualifierDamageType(word: string): string | undefined {
  return (
    matchDamageType(word) ?? (/^anomaly$/i.test(word) ? 'anomaly' : undefined)
  )
}

function matchSpecialty(text: string): SpecialityKey | undefined {
  for (const [kw, key] of Object.entries(specialtyKeywords)) {
    if (text.includes(kw)) return key
  }
  return undefined
}

function isConditional(text: string): boolean {
  return /^(When |After |While |Upon |If )/.test(text.trim())
}

/**
 * Extract all damage type keywords found in text (case-insensitive).
 * Handles pluralized forms like "Ultimates", "EX Special Attacks", etc.
 * Uses longest-first matching to avoid substring false positives
 * (e.g. "Special Attack" matching within "EX Special Attack").
 */
function extractDamageTypes(text: string): string[] {
  // Sort by key length descending so longer keywords match first
  const entries = Object.entries(damageTypeKeywords).sort(
    (a, b) => b[0].length - a[0].length
  )

  const types: string[] = []
  const usedRanges: Array<[number, number]> = []

  for (const [kw, key] of entries) {
    // Check exact keyword
    const idx = text.indexOf(kw)
    if (idx !== -1) {
      const end = idx + kw.length
      const overlaps = usedRanges.some(([s, e]) => idx < e && end > s)
      if (!overlaps) {
        types.push(key)
        usedRanges.push([idx, end])
      }
      continue
    }

    // Check plural forms
    let plural = ''
    if (kw.endsWith('e')) plural = `${kw}s`
    else if (kw.endsWith('y')) plural = `${kw.slice(0, -1)}ies`
    else plural = `${kw}s`

    const pidx = text.indexOf(plural)
    if (pidx !== -1) {
      const end = pidx + plural.length
      const overlaps = usedRanges.some(([s, e]) => pidx < e && end > s)
      if (!overlaps) {
        types.push(key)
        usedRanges.push([pidx, end])
      }
    }
  }

  return types
}

/**
 * Specialty qualifiers are scoped to the clause they appear in and everything
 * after it within the same sentence. Clauses that precede a qualifier (e.g.
 * the "Ether DMG and Physical DMG increase by 25%" half of "Ether DMG and
 * Physical DMG increase by 25%, and Daze dealt by Agents with the Stun
 * specialty increases by 20%") must not inherit it. A specialty stated in an
 * earlier sentence still carries over via `effectiveSpecialty`.
 */
function specialtyForClause(
  sentence: string,
  clauseIndex: number,
  effectiveSpecialty: SpecialityKey | undefined,
  sentSpecialty: SpecialityKey | undefined,
  clauseEnd: number = clauseIndex
): SpecialityKey | undefined {
  if (!effectiveSpecialty) return undefined
  // "the whole squad's ..." names the buff's target, so a specialty stated
  // earlier (or inherited from an earlier sentence) is the trigger, not who
  // benefits. Clauses before the qualifier keep their specialty. `clauseEnd`
  // lets a clause whose qualifier sits between the stat and its verb
  // ("Attribute Anomaly DMG dealt by the whole squad increases by 20%") count
  // as inside the qualifier.
  const squadIdx = sentence.search(/whole\s+(?:squad|team)/i)
  if (squadIdx !== -1 && squadIdx < clauseEnd) return undefined
  if (!sentSpecialty) return effectiveSpecialty
  const specIdx = sentence.search(/specialty/i)
  return specIdx !== -1 && specIdx < clauseIndex
    ? effectiveSpecialty
    : undefined
}

/**
 * Replacement text for a clause removed by a pre-pass. When the removed span
 * carries a "whole squad" qualifier, keep it in place so clauses that follow
 * still read as squad-wide ("... the whole squad's Anomaly Proficiency
 * increases by 30 and Attribute Anomaly DMG increases by 10%").
 */
function removedClauseReplacement(
  sentence: string,
  start: number,
  end: number
): string {
  return /whole\s+(?:squad|team)/i.test(sentence.substring(start, end))
    ? ' the whole squad '
    : ''
}

/**
 * Sentence-level pre-pass: detect and extract ignore/DEF-ign patterns that
 * have damage type qualifiers (e.g. "Basic Attack, EX Special Attack, and
 * Ultimate ignore 10% of enemy Physical RES").
 *
 * Must run BEFORE comma/and splitting, which would destroy the damage type
 * list context.
 *
 * Returns the sentence with the matched ignore clause removed so the
 * remaining text can be processed normally without double-counting.
 */
function extractTypedIgnore(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined,
  sentSpecialty: SpecialityKey | undefined
): string {
  // Match "...<text> ignore[sd]? N% of [the] [enemy's] [all-DMG/attribute] RES/DEF [...]"
  // or "...<text> ignore[sd]? N%/M% of [the] [enemy's] [attribute] RES/DEF [...]"
  // Captures: (1) prefix conjunction, (2) first value, (3) optional second value,
  //           (4) attribute name before RES, (5) RES or DEF
  const ignoreRe =
    /(\s(?:,?\s*and\s+|,\s*|as\s+well\s+as\s+|or\s+))?ignor(?:e[sd]?|ing)\s+(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*(RES|DEF)\b/i

  const match = sentence.match(ignoreRe)
  if (!match) return sentence

  const values = match[3]
    ? [Number(match[2]), Number(match[3])]
    : [Number(match[2])]
  const statType: BonusStatTag['q'] =
    match[5].toUpperCase() === 'RES' ? 'resIgn_' : 'defIgn_'
  const attr = match[4] ? matchAttribute(match[4]) : undefined

  // Extract damage types from everything before the "ignore" clause
  const ignoreStart = sentence.indexOf(match[0])
  const ignoreSpecialty = specialtyForClause(
    sentence,
    ignoreStart,
    specialty,
    sentSpecialty,
    ignoreStart + match[0].length
  )
  const beforeIgnore = sentence.substring(0, ignoreStart)
  const dmgTypes = extractDamageTypes(beforeIgnore)
  const attrs: (AttributeKey | undefined)[] = [attr]

  // When the subject directly before "ignore" is a generic attack noun (e.g.
  // "After an Agent uses an EX Special Attack, ..., attacks ignore 20% of
  // enemy Electric RES"), the ignore applies to all attacks and any damage
  // type keywords earlier in the sentence describe the trigger, not the
  // subject. Leave it for the generic RES-ignore handlers, which produce an
  // untyped ignore.
  if (/(?:^|[\s,;])(?:attacks?|hits?)\s*$/i.test(beforeIgnore)) {
    return sentence
  }

  // Check for "and <Attr> RES/DEF" after the first match (same value, different attribute)
  const afterMatch = sentence.substring(ignoreStart + match[0].length)
  const extraAttrRe = /and\s+(\w+)\s+(?:DMG\s+)?(?:RES|DEF)\b/i
  let extraAttrMatch: RegExpExecArray | null
  let searchPos = 0
  while ((extraAttrMatch = extraAttrRe.exec(afterMatch.substring(searchPos)))) {
    const extraAttr = matchAttribute(extraAttrMatch[1])
    if (extraAttr) attrs.push(extraAttr)
    searchPos += extraAttrMatch.index + extraAttrMatch[0].length
  }

  if (dmgTypes.length > 0) {
    for (const value of values) {
      for (const attr of attrs) {
        for (const dmgType of dmgTypes) {
          bonusStats.push({
            tag: {
              q: statType,
              qt: 'combat',
              ...(attr && { attribute: attr }),
              damageType1: dmgType as BonusStatTag['damageType1'],
            },
            value,
            ...(conditional || values.length > 1 ? { conditional: true } : {}),
            ...(ignoreSpecialty && { specialty: ignoreSpecialty }),
          })
        }
      }
    }
    // Handle additional ignores that share the same damage type context but
    // appear as "and N% of their DEF/RES" without repeating the "ignore" verb
    // (e.g. "ignore 10% of their All-Attribute RES and 10% of their DEF").
    let fullRemovedLen = match[0].length
    let extraTail = afterMatch
    // Loop to handle one or more bare "and N% of ... RES/DEF" clauses
    while (true) {
      const extraNumRe =
        /^\s*(?:,?\s*and\s+)(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)?'?s?\s*(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*(RES|DEF)\b/i
      const extraNumMatch = extraTail.match(extraNumRe)
      if (!extraNumMatch) break
      const extraValues = extraNumMatch[2]
        ? [Number(extraNumMatch[1]), Number(extraNumMatch[2])]
        : [Number(extraNumMatch[1])]
      const extraStatType: BonusStatTag['q'] =
        extraNumMatch[4].toUpperCase() === 'RES' ? 'resIgn_' : 'defIgn_'
      const extraAttr2 = extraNumMatch[3]
        ? matchAttribute(extraNumMatch[3])
        : undefined
      for (const ev of extraValues) {
        for (const dmgType of dmgTypes) {
          bonusStats.push({
            tag: {
              q: extraStatType,
              qt: 'combat',
              ...(extraAttr2 && { attribute: extraAttr2 }),
              damageType1: dmgType as BonusStatTag['damageType1'],
            },
            value: ev,
            ...(conditional || extraValues.length > 1
              ? { conditional: true }
              : {}),
            ...(ignoreSpecialty && { specialty: ignoreSpecialty }),
          })
        }
      }
      fullRemovedLen += extraNumMatch[0].length
      extraTail = extraTail.substring(extraNumMatch[0].length)
      // Continue loop in case there are more (e.g. three parts)
    }
    // Remove the ignore clause(s) from the sentence to avoid double-processing
    return (
      sentence.substring(0, ignoreStart) +
      removedClauseReplacement(
        sentence,
        ignoreStart,
        ignoreStart + fullRemovedLen
      ) +
      sentence.substring(ignoreStart + fullRemovedLen)
    )
  }

  return sentence
}

/**
 * Sentence-level pre-pass: ignore clauses that name Attributes but no attack
 * types ("ignores 20% of the enemy's Fire DMG RES", "... All-Attribute DMG RES
 * and 15% of their Fire DMG RES"). Without it the clause falls through to the
 * generic keyword match, which reads the ignored RES as a plain DMG buff.
 *
 * `extractTypedIgnore` already handles clauses behind a damage type list; this
 * pass only claims the rest.
 *
 * Returns the sentence with the matched ignore clause(s) removed.
 */
function extractAttrIgnore(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined,
  sentSpecialty: SpecialityKey | undefined
): string {
  // The possessor and "of" are optional: the data also writes "ignore 20% of
  // DMG RES", "ignore 7% All-Attribute DMG RES", and "ignore 10% of Physical
  // DMG RES and 15% of DEF".
  const re =
    /ignor(?:e[sd]?|ing)\s+(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%\s+(?:of\s+)?(?:(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+)?(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*(RES|DEF)\b/i
  const match = sentence.match(re)
  if (!match) return sentence

  // Damage-type-qualified ignores were already removed by extractTypedIgnore,
  // so anything matched here is qualified by Attribute alone (or not at all),
  // even when the sentence's trigger mentions attack types.
  const start = sentence.indexOf(match[0])

  const values = match[2]
    ? [Number(match[1]), Number(match[2])]
    : [Number(match[1])]
  const statType: BonusStatTag['q'] =
    match[4].toUpperCase() === 'RES' ? 'resIgn_' : 'defIgn_'
  const primaryAttr = match[3] ? matchAttribute(match[3]) : undefined
  // A "whole squad" qualifier inside this clause (before the ignored stat)
  // makes it squad-wide, so a specialty named earlier is the trigger, not who
  // benefits.
  const ignoreSpecialty = specialtyForClause(
    sentence,
    start,
    specialty,
    sentSpecialty,
    start + match[0].length
  )

  const emit = (
    attr: AttributeKey | undefined,
    value: number,
    stat: BonusStatTag['q'],
    isConditional = conditional
  ) =>
    bonusStats.push({
      tag: { q: stat, qt: 'combat', ...(attr && { attribute: attr }) },
      value,
      ...(isConditional && { conditional: true }),
      ...(ignoreSpecialty && { specialty: ignoreSpecialty }),
    })

  // A split "5%/15%" value encodes a condition (e.g. number of Agents with a
  // specialty), so it is conditional even without a "When/After" trigger.
  const splitValues = !!match[2]
  for (const value of values)
    emit(primaryAttr, value, statType, conditional || splitValues)

  // Trailing entries that share the clause: "... All-Attribute DMG RES and
  // 15% of their Fire DMG RES" or "... Fire DMG RES and Electric DMG RES".
  let removedLen = match[0].length
  let tail = sentence.substring(start + removedLen)
  while (true) {
    const extraRe =
      /^\s*,?\s*and\s+(?:(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)?'?s?\s*)?(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*(RES|DEF)\b/i
    const extra = tail.match(extraRe)
    if (!extra) break
    // An unattributed tail ("and 10% of their All-DMG RES", "and 15% of
    // DEF") still names a stat: RES/DEF matched, so the Attribute is simply
    // absent. Emitting it as untyped keeps it out of the generic keyword
    // fallback, which would otherwise read the ignore as a DMG/DEF buff.
    const extraAttr = extra[3] ? matchAttribute(extra[3]) : undefined
    const extraStat: BonusStatTag['q'] =
      extra[4].toUpperCase() === 'RES' ? 'resIgn_' : 'defIgn_'
    // A repeated clause may omit the value and reuse the clause's own.
    const extraValues = extra[1]
      ? extra[2]
        ? [Number(extra[1]), Number(extra[2])]
        : [Number(extra[1])]
      : values
    const extraSplit = !!extra[2]
    for (const value of extraValues)
      emit(extraAttr, value, extraStat, conditional || extraSplit)
    removedLen += extra[0].length
    tail = tail.substring(extra[0].length)
  }

  return (
    sentence.substring(0, start) +
    removedClauseReplacement(sentence, start, start + removedLen) +
    sentence.substring(start + removedLen)
  )
}

/**
 * Sentence-level pre-pass: detect lists of <Attribute> DMG keywords followed
 * by "increase(s) by N%" (e.g. "Electric DMG and Physical DMG increase by 20%").
 *
 * Must run BEFORE comma/and splitting, which would destroy the list context.
 *
 * Returns the sentence with the matched DMG clause removed.
 */
function extractAttrDmgList(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined,
  sentSpecialty: SpecialityKey | undefined
): string {
  // Every "increase(s) by N%" in the sentence, so a sentence that states an
  // earlier increase ("ATK increases by 15%, and their Ice DMG as well as
  // Ether DMG increase by 30%") does not lose the later Attribute list.
  const incRe =
    /(?:<[^>]+>)?(?:is\s+|are\s+)?increas\w*\s+by\s+(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%/gi
  const matches = [...sentence.matchAll(incRe)]
  if (matches.length === 0) return sentence

  let out = sentence
  // Right to left, so removing a clause keeps the indices of earlier ones.
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i]
    const incIdx = match.index ?? 0
    const windowStart =
      i > 0 ? (matches[i - 1].index ?? 0) + matches[i - 1][0].length : 0
    const beforeInc = out.substring(windowStart, incIdx)
    const value = match[2] ? Number(match[2]) : Number(match[1])

    // The Attribute list that qualifies the increased DMG: "<Attribute> DMG"
    // items joined by "and" / "as well as" / commas, ending at the increase
    // verb. The item nearest the verb decides whether this is an Attribute
    // list at all, so "... and Basic Attack DMG increases by 40%" or
    // "CRIT DMG increases by 40%" stay with the damage-type handlers.
    const items = [...beforeInc.matchAll(/(\w+)\s+(?:Attribute\s+)?DMG\b/gi)]
    if (items.length === 0) continue
    if (!matchAttribute(items[items.length - 1][1])) continue

    const attrs: AttributeKey[] = []
    let expectedStart = beforeInc.length
    for (let k = items.length - 1; k >= 0; k--) {
      const item = items[k]
      const itemEnd = (item.index ?? 0) + item[0].length
      const gap = beforeInc.substring(itemEnd, expectedStart)
      // Only the item nearest the verb may have filler after it
      // ("<Attribute> DMG dealt by the whole squad increases by 30%").
      if (
        k < items.length - 1 &&
        !/^\s*(?:,\s*(?:and\s+|as\s+well\s+as\s+)?|and\s+|as\s+well\s+as\s+|or\s+)\s*$/i.test(
          gap
        )
      )
        break
      const itemAttr = matchAttribute(item[1])
      if (itemAttr) attrs.unshift(itemAttr)
      expectedStart = item.index ?? 0
    }
    if (attrs.length === 0) continue

    const attrSpecialty = specialtyForClause(
      out,
      incIdx,
      specialty,
      sentSpecialty,
      incIdx + match[0].length
    )
    for (const attr of attrs) {
      bonusStats.push({
        tag: { q: 'dmg_', qt: 'combat', attribute: attr },
        value,
        ...(conditional && { conditional: true }),
        ...(attrSpecialty && { specialty: attrSpecialty }),
      })
    }
    out = (
      out.slice(0, windowStart) +
      removedClauseReplacement(out, windowStart, incIdx + match[0].length) +
      out.slice(incIdx + match[0].length)
    ).trim()
  }

  return out
}

/**
 * Sentence-level pre-pass: detect damage-type-qualified "deal N% increased/more DMG"
 * patterns with damage type lists (e.g. "Basic Attack, EX Special Attack, and Ultimate
 * deal 20% increased DMG").
 *
 * Must run BEFORE comma/and splitting, which would destroy the damage type list context.
 *
 * Returns the sentence with the matched DMG clause removed.
 */
function extractTypedDmgIncrease(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined,
  sentSpecialty: SpecialityKey | undefined
): string {
  // Match "<DMG type list> deal(s) N% (increased|more) DMG"
  const dealMatch = sentence.match(
    /(\w[\w\s,]*?)\s+deal(?:s|ing)?\s+(\d+(?:\.\d+)?)%\s+(?:increased|more)\s+DMG/i
  )
  if (dealMatch) {
    const dmgListPart = dealMatch[1]
    const value = Number(dealMatch[2])
    const dmgTypes = extractDamageTypes(dmgListPart)
    const dealStart = sentence.indexOf(dealMatch[0])
    const dealSpecialty = specialtyForClause(
      sentence,
      dealStart,
      specialty,
      sentSpecialty,
      dealStart + dealMatch[0].length
    )

    if (dmgTypes.length > 0) {
      for (const dmgType of dmgTypes) {
        bonusStats.push({
          tag: {
            q: 'dmg_',
            qt: 'combat',
            damageType1: dmgType as BonusStatTag['damageType1'],
          },
          value,
          ...(conditional && { conditional: true }),
          ...(dealSpecialty && { specialty: dealSpecialty }),
        })
      }
      const dealEnd = dealStart + dealMatch[0].length
      return (
        sentence.substring(0, dealStart) +
        removedClauseReplacement(sentence, dealStart, dealEnd) +
        sentence.substring(dealEnd)
      ).trim()
    }
  }

  // Match "DMG is/are increased by N%" or "DMG increases by N%"
  // Also handles "DMG dealt by <types> increases by N%" where types appear
  // between "DMG" and "increases" rather than before "DMG".
  const dmgIncMatch = sentence.match(
    /(?<![-\w])DMG\s+(?:<[^>]+>)?(?:is\s+|are\s+)?.*?increas\w*\s+by\s+(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%/i
  )
  if (dmgIncMatch) {
    const fullMatch = dmgIncMatch[0]
    const dmgIdx = sentence.indexOf(fullMatch)
    const dmgSpecialty = specialtyForClause(
      sentence,
      dmgIdx,
      specialty,
      sentSpecialty,
      dmgIdx + fullMatch.length
    )
    const beforeDmg = sentence.substring(0, dmgIdx).trim()
    // Split values ("10%/60%") use the higher, per-condition value
    const value = dmgIncMatch[2]
      ? Number(dmgIncMatch[2])
      : Number(dmgIncMatch[1])

    // Skip if DMG is part of a stat keyword like "CRIT DMG" or "Sheer DMG"
    const lastWord = beforeDmg.split(/[\s,]+/).pop() ?? ''
    if (/^(CRIT|Sheer)$/i.test(lastWord)) return sentence

    // Extract text between "DMG" and "increases" for damage type lookup
    const afterDmg = fullMatch.substring(3)
    const incrIdx = afterDmg.search(/increas\w*/i)
    const betweenText = afterDmg.substring(0, incrIdx).trim()

    // Damage types qualified by the "DMG" noun being increased. They can sit
    // before it (its own qualifier, e.g. "Attribute Anomaly DMG", or a shared
    // list such as "Ultimate and Chain Attack DMG") and/or between it and the
    // increase verb ("DMG dealt by Attribute Anomaly", or a second entry in
    // "Attribute Anomaly DMG and Disorder DMG ... increase by 25%").
    // Only the clause directly before "DMG" is scanned, so trigger types
    // earlier in the sentence ("... triggers Abloom or Disorder on an
    // enemy, Attribute Anomaly DMG ...") are not misattributed.
    const lastClause = beforeDmg.split(/[,;]/).pop()?.trim() ?? ''
    const leadType = matchQualifierDamageType(lastWord)
    const dmgTypes = [
      ...(leadType ? [leadType] : []),
      ...extractDamageTypes(lastClause),
      ...extractDamageTypes(betweenText),
    ].filter((t, i, all) => all.indexOf(t) === i)

    if (dmgTypes.length > 0) {
      for (const dmgType of dmgTypes) {
        bonusStats.push({
          tag: {
            q: 'dmg_',
            qt: 'combat',
            damageType1: dmgType as BonusStatTag['damageType1'],
          },
          value,
          ...(conditional && { conditional: true }),
          ...(dmgSpecialty && { specialty: dmgSpecialty }),
        })
      }
      return (
        sentence.substring(0, dmgIdx) +
        removedClauseReplacement(sentence, dmgIdx, dmgIdx + fullMatch.length) +
        sentence.substring(dmgIdx + fullMatch.length)
      ).trim()
    }

    // Generic "DMG … increases by N%" with no specific damage type
    if (beforeDmg === '') {
      bonusStats.push({
        tag: { q: 'dmg_', qt: 'combat' },
        value,
        ...(conditional && { conditional: true }),
        ...(dmgSpecialty && { specialty: dmgSpecialty }),
      })
      return (
        sentence.substring(0, dmgIdx) +
        removedClauseReplacement(sentence, dmgIdx, dmgIdx + fullMatch.length) +
        sentence.substring(dmgIdx + fullMatch.length)
      ).trim()
    }
  }

  return sentence
}

/**
 * Sentence-level pre-pass: scopes a plain stat increase to the hit types named
 * in its trigger ("When Agents' Basic Attack, Special Attack, and Ultimate hit
 * enemies, PEN Ratio increases by 10%"). Emits one entry per listed hit type
 * so the bonus only applies to hits of those types.
 *
 * Only stats that support damage-type scoping are handled; others fall through
 * to the generic handlers.
 *
 * Returns the sentence with the matched clause removed.
 */
function extractHitScopedStat(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined
): string {
  const match = sentence.match(
    /^(.*?)\bhit(?:s)?\s+enemies?,\s*(.+?)\s+(?:<[^>]+>)?increas(?:e[sd]?|ing)\s+by\s+(\d+)(?:%\/(\d+))?%/i
  )
  if (!match) return sentence

  const dmgTypes = extractDamageTypes(match[1])
  if (dmgTypes.length === 0) return sentence

  const statPart = match[2].trim()
  const statKey = Object.entries(statKeywords)
    .sort((a, b) => b[0].length - a[0].length)
    .find(([kw]) => statPart.toUpperCase().startsWith(kw.toUpperCase()))?.[1]
  if (
    !statKey ||
    !bonusStatDmgTypeIncStats.includes(
      statKey as (typeof bonusStatDmgTypeIncStats)[number]
    )
  )
    return sentence

  const value = match[4] ? Number(match[4]) : Number(match[3])
  const hitStart = match.index ?? 0
  const scopedSpecialty = specialtyForClause(
    sentence,
    hitStart,
    specialty,
    undefined,
    hitStart + match[0].length
  )
  for (const dmgType of dmgTypes) {
    bonusStats.push({
      tag: {
        q: statKey as BonusStatTag['q'],
        qt: 'combat',
        damageType1: dmgType as BonusStatTag['damageType1'],
      },
      value,
      ...(conditional && { conditional: true }),
      ...(scopedSpecialty && { specialty: scopedSpecialty }),
    })
  }
  return ''
}

/**
 * Sentence-level pre-pass: lift flat "Anomaly Proficiency increases by N"
 * clauses out of the sentence.
 *
 * Must run before the DMG pre-passes: their `<...> DMG ... increases by N%`
 * scan spans the whole sentence, so it swallows an earlier "... Anomaly
 * Proficiency increases by 30 and Attribute Anomaly DMG increases by 10%"
 * clause and only the DMG half survives (Blazing Radiance).
 *
 * Returns the sentence with the matched clauses removed.
 */
function extractAnomalyProficiency(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined
): string {
  const apRe =
    /(?:(?:the\s+)?(?:whole\s+)?(?:squad|team)'s\s+|their\s+|its\s+|Agent's\s+)?Anomaly\s+Proficiency\s+(?:<[^>]+>)?(?:increases?|is\s+increased)\s+by\s+(\d+)(?:\s*(?:%\/|\/)\s*(\d+))?|(?:increases?|increased)\s+(?:(?:the\s+)?(?:whole\s+)?(?:squad|team)'s\s+|Agent's\s+)?Anomaly\s+Proficiency\s+by\s+(\d+)(?:\s*(?:%\/|\/)\s*(\d+))?/gi

  let out = sentence
  let match: RegExpExecArray | null
  while ((match = apRe.exec(out)) !== null) {
    const apSpecialty = specialtyForClause(
      out,
      match.index,
      specialty,
      undefined,
      match.index + match[0].length
    )
    bonusStats.push({
      tag: { q: 'anomProf', qt: 'combat' },
      // Split values ("20/60") use the higher, per-condition value.
      value: Number(match[2] ?? match[4] ?? match[1] ?? match[3]),
      ...(conditional && { conditional: true }),
      ...(apSpecialty && { specialty: apSpecialty }),
    })
    out = (
      out.slice(0, match.index) +
      removedClauseReplacement(
        out,
        match.index,
        match.index + match[0].length
      ) +
      out.slice(match.index + match[0].length)
    ).trim()
    apRe.lastIndex = 0
  }

  return out
}

/**
 * Sentence-level pre-pass: lift "<Attribute> [and <Attribute>] <stat> ...
 * increases by N%" clauses (e.g. "Wind CRIT DMG increases by 40%", "Wind and
 * Ice CRIT DMG dealt increases by 80%") into one entry per named Attribute. It
 * has to run before the sentence is split on "and", which would otherwise
 * separate the Attribute list from the stat it qualifies. Attribute scoping
 * only makes sense for stats that are evaluated per damage instance.
 *
 * Returns the sentence with the matched clauses removed.
 */
function extractAttributeScopedStat(
  sentence: string,
  bonusStats: BuffBonusStat[],
  conditional: boolean,
  specialty: SpecialityKey | undefined
): string {
  // Blank out markup (keeping string length) so matches can be cut from the
  // original sentence by index.
  const plain = sentence.replace(/<[^>]+>/g, (markup) =>
    ' '.repeat(markup.length)
  )
  // Only Attribute names may make up the list, so an unrelated word (e.g.
  // "their") cannot be swallowed along with the stat it qualifies.
  const attributeWords = Object.keys(attributeKeywords).join('|')
  const re = new RegExp(
    `((?:(?:${attributeWords})\\s*(?:,\\s*|and\\s+|or\\s+))*(?:${attributeWords}))\\s+(CRIT DMG|CRIT Rate|PEN Ratio|Sharp DMG|Sheer DMG|Laceration DMG)\\b[^%]*?(\\d+)(?:%\\/(\\d+))?%`,
    'gi'
  )
  const matches = [...plain.matchAll(re)].reverse()

  let out = sentence
  for (const match of matches) {
    const statKey = Object.entries(statKeywords).find(
      ([kw]) => kw.toUpperCase() === match[2].trim().toUpperCase()
    )?.[1]
    const attrs = match[1]
      .split(/,\s*|\s+(?:and|or)\s+/i)
      .map((word) => matchAttribute(word.trim()))
      .filter((attr): attr is AttributeKey => !!attr)
    if (
      !statKey ||
      attrs.length < 1 ||
      !bonusStatAttributeStats.includes(
        statKey as (typeof bonusStatAttributeStats)[number]
      )
    )
      continue

    const value = Number(match[4] ?? match[3])
    const attrSpecialty = specialtyForClause(
      sentence,
      match.index ?? 0,
      specialty,
      undefined,
      (match.index ?? 0) + match[0].length
    )
    for (const attr of attrs)
      bonusStats.push({
        tag: {
          q: statKey as BonusStatTag['q'],
          qt: 'combat',
          attribute: attr,
        },
        value,
        ...(conditional && { conditional: true }),
        ...(attrSpecialty && { specialty: attrSpecialty }),
      })
    out = (
      out.slice(0, match.index) +
      removedClauseReplacement(
        out,
        match.index ?? 0,
        (match.index ?? 0) + match[0].length
      ) +
      out.slice(match.index! + match[0].length)
    ).trim()
  }

  return out
}

/**
 * "Attack or Armorer specialty" names two qualifying specialties, so the stats
 * of that sentence apply to either one. Split such a sentence into one variant
 * per specialty so the single-specialty logic below handles each of them.
 */
function expandSpecialtyVariants(sentence: string): string[] {
  const match = sentence.match(/(\w+)\s+(?:or|and)\s+(\w+)\s+specialty\b/i)
  if (!match) return [sentence]
  const first = matchSpecialty(match[1])
  const second = matchSpecialty(match[2])
  if (!first || !second || first === second) return [sentence]
  const head = sentence.slice(0, match.index)
  const tail = sentence.slice(match.index! + match[0].length)
  return [match[1], match[2]].map((word) => `${head}${word} specialty${tail}`)
}

/**
 * Parse buff description text into structured stat effects.
 *
 * Handles the rich-text format used in DA/Shiyu season JSON:
 *   `<color=#HEX>text</color>` tags, `·` bullet points, percentage/flat values.
 */
export function parseBuffDescription(desc: string): BuffConfig {
  const bonusStats: BuffBonusStat[] = []
  const enemyStats: BuffEnemyStat[] = []

  // Strip rich-text tags (<color>, <Term:...>, <IconMap:...>)
  // and normalize thousand separators ("1,000" → "1000")
  const stripped = desc
    .replace(/<color=#[A-Fa-f0-9]{6}>/g, '')
    .replace(/<\/color>/g, '')
    .replace(/<Term:[^>]*>/g, '')
    .replace(/<\/Term>/g, '')
    .replace(/<IconMap:[^>]*>/g, '')
    .replace(/(\d),(\d)/g, '$1$2')

  // Split by bullet points
  const bullets = stripped
    .split(/·/)
    .map((s) => s.trim())
    .filter(Boolean)

  // Description-level stack cap for per-stack phrasing split across
  // sentences/bullets (e.g. "...stacking up to 2 times... For every stack
  // of Blight Mark... take 8% more Attribute Anomaly DMG", or "they gain 5
  // stacks of Into Flames. Each stack ... increases DMG dealt by 10%.").
  // Effects with their own same-sentence cap ("(max 3 stacks)") override this.
  const descCapMatch = stripped.match(
    /(?:stacking|stack)\s+up\s+to\s+(\d+)\s+times|up\s+to\s+a\s+maximum\s+of\s+(\d+)\s+stacks|can\s+stack\s+up\s+to\s+(\d+)\s+times|gains?\s+(\d+)\s+stacks?\s+of|(\d+)\s+stacks?\s+max\b/gi
  )
  const descCap = descCapMatch
    ? Math.max(
        ...descCapMatch.map((m) => {
          const n = m.match(/(\d+)/)
          return n ? Number(n[1]) : 1
        })
      )
    : 1

  for (const bullet of bullets) {
    // Split each bullet into sentences by period
    const sentences = bullet
      // Split on sentence periods only: a decimal point ("7.5%") is not a
      // sentence break, and a trailing period after a number still is.
      .split(/(?<!\d)\.|\.(?!\d)/)
      .map((s) => s.trim())
      .filter(Boolean)

    // Track specialty across sentences within the same bullet.
    // When a sentence explicitly mentions a specialty (e.g. "Agents with Attack specialty"),
    // subsequent sentences that refer back (e.g. "Their Basic Attack DMG...") inherit it.
    let bulletSpecialty: SpecialityKey | undefined

    for (const sentence of sentences.flatMap(expandSpecialtyVariants)) {
      // Detect specialty condition at sentence level. Squad-composition
      // conditions ("... 2/3 Agents with the Anomaly specialty in the
      // squad") describe the team, not the optimized Agent, so they must not
      // scope the stats that follow.
      const sentSpecialtyMatch = sentence.match(
        /(?:for (?:Agents? )?(?:with|of) )(\w+) specialty|(?:with|of) (?:the )?(\w+) specialty|(\w+) specialty Agents?/i
      )
      const sentSpecialty =
        sentSpecialtyMatch && !/\bthere\s+(?:are|is)\b/i.test(sentence)
          ? matchSpecialty(
              sentSpecialtyMatch[1] ??
                sentSpecialtyMatch[2] ??
                sentSpecialtyMatch[3]
            )
          : undefined
      // Update bullet-level specialty if this sentence has an explicit one
      if (sentSpecialty) bulletSpecialty = sentSpecialty
      // A specialty only carries into a later sentence when that sentence
      // refers back to its subject ("...their Basic Attack DMG..."). A
      // sentence that introduces a new subject ("After an Agent uses...")
      // must not inherit it.
      const inheritsBullet =
        !!bulletSpecialty && /\b(their|they|them|its)\b/i.test(sentence)
      // Use bullet-level specialty as fallback for sentences that don't re-state it
      const effectiveSpecialty =
        sentSpecialty ?? (inheritsBullet ? bulletSpecialty : undefined)

      // Detect stack multiplier: "stacking up to N times",
      // "stack up to N times", "up to a maximum of N stacks"
      const stackMatch = sentence.match(
        /(?:stacking|stack)\s+up\s+to\s+(\d+)\s+times|up\s+to\s+a\s+maximum\s+of\s+(\d+)\s+stacks|can\s+stack\s+up\s+to\s+(\d+)\s+times|\(\s*max(?:imum)?\s+(\d+)\s+stacks?\s*\)|(\d+)\s+stacks?\s+max\b/i
      )
      const stackMult = stackMatch
        ? Number(
            stackMatch[1] ??
              stackMatch[2] ??
              stackMatch[3] ??
              stackMatch[4] ??
              stackMatch[5]
          )
        : 1

      // Track how many bonus/enemy stats existed before this sentence
      // so we can apply stack multiplier to sentence-local stats
      const bonusStatsBefore = bonusStats.length
      const enemyStatsBefore = enemyStats.length

      const sentenceConditional = isConditional(sentence)

      // Pre-pass: lift flat "Anomaly Proficiency increases by N" clauses out
      // before the DMG pre-passes below can swallow them.
      let processedSentence = extractAnomalyProficiency(
        sentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty
      )

      // Pre-pass: expand "<Attribute> and <Attribute> <stat>" clauses into one
      // attribute-scoped stat each.
      processedSentence = extractAttributeScopedStat(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty
      )

      // Pre-pass: scope a stat increase to a hit-type trigger list
      // (e.g. "...Basic Attack, Special Attack, and Ultimate hit enemies,
      // PEN Ratio increases by 10%")
      processedSentence = extractHitScopedStat(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty
      )

      // Pre-pass: extract damage-type-qualified ignore patterns before
      // comma/and splitting destroys the damage type list context
      processedSentence = extractTypedIgnore(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty,
        sentSpecialty
      )

      // Pre-pass: extract ignores that name Attributes but no attack types
      // (e.g. "ignores 20% of the enemy's Fire DMG RES")
      processedSentence = extractAttrIgnore(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty,
        sentSpecialty
      )

      // Pre-pass: extract <Attribute> DMG lists (e.g. "Electric DMG and Physical DMG increase by 20%")
      // Must run BEFORE typed DMG increase so attribute-qualified DMG like
      // "Ice DMG increases by 30%" is not mis-identified as a damage-type-qualified
      // buff due to a conditional trigger earlier in the sentence (e.g. "uses EX Special Attack").
      processedSentence = extractAttrDmgList(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty,
        sentSpecialty
      )

      // Pre-pass: extract damage-type-qualified "deal N% increased DMG" patterns
      processedSentence = extractTypedDmgIncrease(
        processedSentence,
        bonusStats,
        sentenceConditional,
        effectiveSpecialty,
        sentSpecialty
      )

      // Split by commas and conjunctions to isolate individual effects
      const segments = processedSentence
        .split(/,|(?: and )|(?:; )/)
        .map((s) => s.trim())
        .filter(Boolean)

      // Whether the specialty / whole-squad qualifier stated in this sentence
      // has already been passed; only the clauses after it are scoped by it.
      let specialtyScopePassed = false
      let squadScopePassed = false

      for (const seg of segments) {
        // The qualifier can sit in a clause that carries no stat of its own and
        // is skipped below ("After an Armorer specialty Agent uses EX Special
        // Attack, their DEF increases by 10%"), so both flags are updated
        // before any clause is skipped.
        if (/specialty/i.test(seg)) specialtyScopePassed = true
        if (/whole\s+(?:squad|team)/i.test(seg)) squadScopePassed = true

        // Skip sentences that are purely conditional without a stat effect
        if (/^(When |After |While |Upon |If )/.test(seg) && !/[+]?\d/.test(seg))
          continue

        // Skip Anomaly Buildup (Rate) — not mappable as a standalone stat.
        // Enemy "Anomaly Buildup RES" clauses are handled further down.
        if (/Anomaly Buildup(?!\s*RES)/i.test(seg)) continue

        const conditional = isConditional(seg) || sentenceConditional

        // Detect specialty condition from "For Agents with/of X specialty" or "Agents with X specialty" patterns
        const specialtyMatch = seg.match(
          /(?:for (?:Agents? )?(?:with|of) |Agents? (?:with|of) )(\w+) specialty|(\w+) specialty Agents?/i
        )
        const segmentSpecialty = specialtyMatch
          ? matchSpecialty(specialtyMatch[1] ?? specialtyMatch[2])
          : undefined
        // Fall back to the specialty stated earlier in this sentence, or one
        // inherited from an earlier sentence in the same bullet
        // (e.g. "Their Basic Attack DMG..." continuing from "Agents with
        // Attack specialty"). Clauses that precede a qualifier stated in this
        // sentence stay unqualified.
        // "the whole squad's ..." names the buff's target, so a specialty
        // stated earlier is its trigger, not who benefits. The qualifier
        // carries to the clauses that follow it, not to those before it.
        const squadWide = squadScopePassed
        const specialty = squadWide
          ? undefined
          : (segmentSpecialty ??
            (sentSpecialty && !specialtyScopePassed
              ? undefined
              : effectiveSpecialty))

        // Handle split percentage values like "5%/15%" in ignore clauses
        // (conditional buffs with different values based on e.g. number of Anomaly agents)
        const splitIgnoreMatch = seg.match(
          /ignor(?:e[sd]?|ing)\s+(\d+(?:\.\d+)?)%\/(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*RES/i
        )
        if (splitIgnoreMatch) {
          for (const value of [
            Number(splitIgnoreMatch[1]),
            Number(splitIgnoreMatch[2]),
          ]) {
            bonusStats.push({
              tag: { q: 'resIgn_', qt: 'combat' },
              value,
              conditional: true,
              ...(specialty && { specialty }),
            })
          }
          continue
        }

        // --- Defense/RES ignore (must check before generic stat patterns) ---
        const defIgnMatch = seg.match(
          /ignor(?:e|ing)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(?:all[- ]?(?:DMG|attribute)\s+)?DEF/i
        )
        if (defIgnMatch) {
          bonusStats.push({
            tag: { q: 'defIgn_', qt: 'combat' },
            value: Number(defIgnMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // Accepts "... RES" and "... <Attribute> DMG RES" alike.
        const resIgnMatch = seg.match(
          /ignor(?:e|ing)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(?:all[- ]?(?:DMG|attribute)\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*RES/i
        )
        if (resIgnMatch) {
          const attr = matchAttribute(seg)
          bonusStats.push({
            tag: {
              q: 'resIgn_',
              qt: 'combat',
              ...(attr && { attribute: attr }),
            },
            value: Number(resIgnMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // Also handle "ignore N% of the target's All-DMG RES"
        const resIgnMatch2 = seg.match(
          /ignor(?:e|ing)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:target'?s?\s+)All[- ]DMG\s+RES/i
        )
        if (resIgnMatch2) {
          bonusStats.push({
            tag: { q: 'resIgn_', qt: 'combat' },
            value: Number(resIgnMatch2[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- "ignore[s] N% of the Boss's DEF/RES" (a possessive subject
        // other than enemy/target/their, e.g. a named boss). Without this the
        // clause falls through to the generic keyword match, which reads the
        // ignored DEF as a DEF buff. ---
        const possessiveIgnMatch = seg.match(
          /ignor(?:e[sd]?|ing)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:\w+\s+){0,3}?\w+'s\s+(?:(?:All[- ]?(?:DMG|attribute))\s+)?(?:(\w+)\s+)?(?:(?:Attribute|DMG)\s+)*(RES|DEF)\b/i
        )
        if (possessiveIgnMatch) {
          const isRes = possessiveIgnMatch[3].toUpperCase() === 'RES'
          const attr = possessiveIgnMatch[2]
            ? matchAttribute(possessiveIgnMatch[2])
            : undefined
          bonusStats.push({
            tag: {
              q: isRes ? 'resIgn_' : 'defIgn_',
              qt: 'combat',
              ...(isRes && attr && { attribute: attr }),
            },
            value: Number(possessiveIgnMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- Check for "ignore N% of enemy [Attribute] RES" ---
        const attrResIgnMatch = seg.match(
          /ignor(?:e[sd]?|ing)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(\w+)\s+(?:(?:Attribute|DMG)\s+)*RES/i
        )
        if (attrResIgnMatch) {
          const attr = matchAttribute(attrResIgnMatch[2])
          if (attr) {
            bonusStats.push({
              tag: { q: 'resIgn_', qt: 'combat', attribute: attr },
              value: Number(attrResIgnMatch[1]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // Skip "Daze recovery speed" and "Stun recovery speed" — not useful in buff context
        if (/(?:Daze|Stun) recovery speed/i.test(seg)) continue

        // --- Passive voice: "N% of the enemy's All-Attribute RES is ignored" ---
        const passiveResIgnMatch = seg.match(
          /(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(?:enem(?:y|ies)|target|their)'?s?\s+(?:All[- ]Attribute\s+)?RES\s+is\s+ignored/i
        )
        if (passiveResIgnMatch) {
          bonusStats.push({
            tag: { q: 'resIgn_', qt: 'combat' },
            value: Number(passiveResIgnMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- "decreases by N%" / "reduces by N%" (enemy stat reductions) ---
        const decMatch = seg.match(
          /(?:enem(?:y|ies)'?s?|their|the)\s+(.+?)\s+(?:decreases?|reduces?)\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (decMatch) {
          const enemyStatName = decMatch[1]
          const value = Number(decMatch[2])

          if (/Stun recovery speed/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'unstun_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (
            /All[- ]?Attribute(?:\s+DMG)?\s+RES/i.test(enemyStatName) ||
            /All[- ]?DMG\s+RES/i.test(enemyStatName)
          ) {
            enemyStats.push({
              tag: { q: 'resRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          const decAttr = matchAttribute(enemyStatName)
          if (decAttr && /RES/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: decAttr },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (/DEF/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'defRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- "drops by N%" (enemy RES reduction) ---
        const dropMatch = seg.match(
          /(?:enem(?:y|ies)'?s?|their)\s+(\w+)\s+RES\s+drops?\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (dropMatch) {
          const attr = matchAttribute(dropMatch[1])
          if (attr) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: attr },
              value: Number(dropMatch[2]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- "drops by N%" for DEF (e.g. "enemy DEF drops by 10%") ---
        const defDropMatch = seg.match(
          /(?:enem(?:y|ies)'?s?|their)\s+DEF\s+drops?\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (defDropMatch) {
          enemyStats.push({
            tag: { q: 'defRed_' },
            value: Number(defDropMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- "<possessor>'s <Attribute> RES reduces by N%"
        // (e.g. "the enemy's Wind RES reduces by 15%") ---
        const resReducesMatch = seg.match(
          /(?:the\s+)?(?:enem(?:y|ies)|target|boss)(?:'s)?\s+(\w+)\s+RES\s+(?:is\s+)?reduc(?:e[sd]?|ing)\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (resReducesMatch) {
          const attr = matchAttribute(resReducesMatch[1])
          if (attr) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: attr },
              value: Number(resReducesMatch[2]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- "is reduced by N%" (enemy stat reduction) ---
        const reducedMatch = seg.match(
          /(?:enem(?:y|ies)'?s?|their)\s+(.+?)\s+is\s+(?:\w+\s+)*reduced\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (reducedMatch) {
          const enemyStatName = reducedMatch[1]
          const value = Number(reducedMatch[2])

          if (
            /All[- ]?Attribute(?:\s+DMG)?\s+RES/i.test(enemyStatName) ||
            /All[- ]?DMG\s+RES/i.test(enemyStatName)
          ) {
            enemyStats.push({
              tag: { q: 'resRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          const redAttr = matchAttribute(enemyStatName)
          if (redAttr && /RES/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: redAttr },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (/DEF/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'defRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- Bare "All-Attribute RES is reduced by N%" without enemy/their prefix ---
        // Handles cases after comma/and split where the subject is omitted,
        // e.g. "their DEF is reduced by 15%, and All-Attribute RES is reduced by 15%"
        // -> second segment "All-Attribute RES is reduced by 15%" has no prefix.
        const bareReducedMatch = seg.match(
          /^\s*(?:and\s+)?(.+?)\s+is\s+(?:\w+\s+)*reduced\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (bareReducedMatch && /RES|DEF/i.test(bareReducedMatch[1])) {
          const enemyStatName = bareReducedMatch[1]
            .replace(/^(?:and|or)\s+/i, '')
            .trim()
          const value = Number(bareReducedMatch[2])

          if (
            /All[- ]?Attribute(?:\s+DMG)?\s+RES/i.test(enemyStatName) ||
            /All[- ]?DMG\s+RES/i.test(enemyStatName)
          ) {
            enemyStats.push({
              tag: { q: 'resRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          const redAttr = matchAttribute(enemyStatName)
          if (redAttr && /RES/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: redAttr },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (/DEF/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'defRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- Bare "All-Attribute DMG RES reduces by N%" (no enemy/their
        // prefix and the active verb, e.g. "the enemy's DEF reduces by 25% and
        // All-Attribute DMG RES reduces by 10%") ---
        const bareReducesMatch = seg.match(
          /^\s*(?:and\s+)?(.+?)\s+(?:decreases?|reduces?)\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (bareReducesMatch && /(?:RES|DEF)\b/i.test(bareReducesMatch[1])) {
          const enemyStatName = bareReducesMatch[1]
            .replace(/^(?:and|or)\s+/i, '')
            .trim()
          const value = Number(bareReducesMatch[2])

          if (
            /All[- ]?Attribute(?:\s+DMG)?\s+RES/i.test(enemyStatName) ||
            /All[- ]?DMG\s+RES/i.test(enemyStatName)
          ) {
            enemyStats.push({
              tag: { q: 'resRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          const redAttr = matchAttribute(enemyStatName)
          if (redAttr && /RES/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: redAttr },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (/DEF/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'defRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- Zone buffs: "Daze value dealt ... is reduced by N%" (enemy takes less Daze) ---
        // Must run before the generic keyword fallback, which would
        // misread it as a dazeInc_ increase.
        const dazeDealtRedMatch = seg.match(
          /Daze(?:\s+value)?\s+dealt[^.]*?reduced\s+by\s+(\d+)%/i
        )
        if (dazeDealtRedMatch) {
          enemyStats.push({
            tag: { q: 'dazeRed_' },
            value: Number(dazeDealtRedMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- Agent-side "Daze dealt ... increases by N%" (attacker Daze
        // multiplier). Keep the specialty qualifier so it only applies to
        // matching Agents. Must run before the generic keyword fallback, which
        // would misroute it to the enemy dazeInc_ stat.
        const dazeDealtIncMatch = seg.match(
          /Daze(?:\s+value)?\s+dealt\b.*?increas\w*(?:\s+by)?\s+(\d+)%/i
        )
        if (dazeDealtIncMatch) {
          bonusStats.push({
            tag: { q: 'dazeInc_', qt: 'combat' },
            value: Number(dazeDealtIncMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- Zone buffs: "DMG it/they takes is reduced by N%" (enemy takes less DMG) ---
        // There is no enemy damage-taken stat; skip so the generic fallback
        // below does not misread it as a damage increase.
        if (/DMG[^.]*?\btakes?\b[^.]*?reduced\s+by\s+\d+%/i.test(seg)) continue

        // --- Zone buffs: "<Type> DMG taken by N%" (the enemy takes more of
        // that damage type, e.g. "Anomaly DMG taken by 7.5%") ---
        const dmgTakenMatch = seg.match(
          /(\w+)\s+DMG\s+taken\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (dmgTakenMatch) {
          const takenAttr = matchAttribute(dmgTakenMatch[1])
          const takenDmgType = matchQualifierDamageType(dmgTakenMatch[1])
          if (takenAttr || takenDmgType) {
            bonusStats.push({
              tag: {
                q: 'dmg_',
                qt: 'combat',
                ...(takenAttr && { attribute: takenAttr }),
                ...(takenDmgType && {
                  damageType1: takenDmgType as BonusStatTag['damageType1'],
                }),
              },
              value: Number(dmgTakenMatch[2]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- Zone buffs that are not player damage buffs: the enemy taking
        // less damage ("The Boss takes 40% less Anomaly DMG") and damage
        // dealt to a boss part ("DMG taken by Corruptive Barrier"). ---
        if (/\d+(?:\.\d+)?%\s+less\b/i.test(seg)) continue
        if (/\bDMG\s+taken\s+by\b/i.test(seg)) continue

        // --- Zone buffs: "Anomaly Buildup RES increases by N%" (enemy RES gain) ---
        // Must run before the generic keyword fallback, which would
        // misread it as bonus Anomaly Mastery.
        // Handles both word orders: "RES increases by N" and "increases RES by N".
        const anomResIncMatch = seg.match(
          /(?:Anomaly\s+Buildup\s+RES\s+(?:<[^>]+>)?increases?\s+by|increases?\s+(?:All[- ]Attribute\s+)?Anomaly\s+Buildup\s+RES\s+by)\s+(\d+)%/i
        )
        if (anomResIncMatch) {
          enemyStats.push({
            tag: { q: 'anomBuildupRes_' },
            value: Number(anomResIncMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // --- "X reduces <enemy stat> by N%" (enemy stat reductions) ---
        // e.g. "each stack of Self-Sacrifice reduces The Thrall's DEF by 8%".
        // Must run before the /reduc/ safety guard below.
        const reducesMatch = seg.match(
          /reduces?\s+(?:the\s+|their\s+)?(.+?)\s+by\s+(\d+)%/i
        )
        if (reducesMatch) {
          const enemyStatName = reducesMatch[1]
          const value = Number(reducesMatch[2])

          if (
            /All[- ]?Attribute(?:\s+DMG)?\s+RES/i.test(enemyStatName) ||
            /All[- ]?DMG\s+RES/i.test(enemyStatName)
          ) {
            enemyStats.push({
              tag: { q: 'resRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          const reducesAttr = matchAttribute(enemyStatName)
          if (reducesAttr && /RES/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: reducesAttr },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }

          if (/DEF/i.test(enemyStatName)) {
            enemyStats.push({
              tag: { q: 'defRed_' },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // Generic safety: a segment describing a reduction that wasn't
        // claimed by an explicit handler must not fall through to the
        // increase-oriented keyword matching below.
        if (/reduc/i.test(seg)) continue

        // --- "drops by N%" for RES within larger phrases ---
        const resDropMatch = seg.match(
          /(\w+)\s+RES\s+(?:<[^>]+>)?drops?\s+by\s+(\d+)%/i
        )
        if (resDropMatch) {
          const attr = matchAttribute(resDropMatch[1])
          if (attr) {
            enemyStats.push({
              tag: { q: 'resRed_', attribute: attr },
              value: Number(resDropMatch[2]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // --- Percentage stat increases ---
        // "X% more DMG" / "X% more <Attribute> DMG" / "X% more <DamageType> DMG" (generic damage)
        const moreDmgMatch = seg.match(
          /(\d+(?:\.\d+)?)%\s+more\s+(?:(\w+)\s+)?DMG/i
        )
        if (moreDmgMatch) {
          const moreAttr = moreDmgMatch[2]
            ? matchAttribute(moreDmgMatch[2])
            : undefined
          const moreDmgType = moreDmgMatch[2]
            ? matchQualifierDamageType(moreDmgMatch[2])
            : undefined
          bonusStats.push({
            tag: {
              q: 'dmg_',
              qt: 'combat',
              ...(moreAttr && { attribute: moreAttr }),
              ...(moreDmgType && {
                damageType1: moreDmgType as BonusStatTag['damageType1'],
              }),
            },
            value: Number(moreDmgMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "[Qualifier] deals N% bonus [Qualifier] [stat]" (e.g., "Abloom deals 10% bonus DMG",
        // "Agents deal 30% bonus Ice DMG", "deals 10% bonus Aftershock", "deals 10% bonus CRIT DMG")
        // Must run before plain `bonusDmgMatch` so it can capture the prefix qualifier (e.g. "Abloom").
        const dealsBonusMatch = seg.match(
          /(.*?)\s*deals?\s+(\d+)%\s+bonus\s+(.*)/i
        )
        if (dealsBonusMatch) {
          const prefix = dealsBonusMatch[1].trim()
          const afterBonus = dealsBonusMatch[3].trim()
          // Check if followed by a specific stat keyword (e.g. "CRIT DMG")
          let statKey: BonusStatTag['q'] = 'dmg_'
          for (const [kw, sk] of Object.entries(statKeywords)) {
            if (afterBonus.toUpperCase().startsWith(kw.toUpperCase())) {
              statKey = sk as BonusStatTag['q']
              break
            }
          }
          // Extract qualifiers: prefix may hold a damage type (e.g. "Abloom")
          // or attribute (e.g. "Ice deals ..."), suffix may hold an attribute
          // (e.g. "... bonus Ice DMG") or damage type (e.g. "... bonus Aftershock").
          const prefixDmgType = prefix ? matchDamageType(prefix) : undefined
          const prefixAttr = prefix ? matchAttribute(prefix) : undefined
          const suffixAttr = afterBonus ? matchAttribute(afterBonus) : undefined
          const suffixDmgType = afterBonus
            ? matchDamageType(afterBonus)
            : undefined
          bonusStats.push({
            tag: {
              q: statKey,
              qt: 'combat',
              ...((suffixAttr || prefixAttr) && {
                attribute: suffixAttr || prefixAttr,
              }),
              ...((prefixDmgType || suffixDmgType) && {
                damageType1: (prefixDmgType ||
                  suffixDmgType) as BonusStatTag['damageType1'],
              }),
            },
            value: Number(dealsBonusMatch[2]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "N% bonus [Attribute] DMG" / "N% bonus [DamageType] DMG" / "N% bonus DMG" (no "deals" verb)
        const bonusDmgMatch = seg.match(
          /(\d+(?:\.\d+)?)%\s+bonus\s+(?:(\w+)\s+)?DMG/i
        )
        if (bonusDmgMatch) {
          const qualifier = bonusDmgMatch[2]?.trim()
          const attr = qualifier ? matchAttribute(qualifier) : undefined
          const dmgType = qualifier
            ? matchQualifierDamageType(qualifier)
            : undefined
          // Qualifiers that name their own stat ("Sharp DMG", "Sheer DMG",
          // "Laceration DMG") map to it instead of generic DMG.
          const qualifierStatKey = qualifier
            ? Object.entries(statKeywords).find(
                ([kw]) => kw.toUpperCase() === `${qualifier} DMG`.toUpperCase()
              )?.[1]
            : undefined
          bonusStats.push({
            tag: {
              q: (qualifierStatKey as BonusStatTag['q']) ?? 'dmg_',
              qt: 'combat',
              ...(attr && { attribute: attr }),
              ...(dmgType && {
                damageType1: dmgType as BonusStatTag['damageType1'],
              }),
            },
            value: Number(bonusDmgMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "N% <Attribute> DMG" / "N% <DamageType> DMG" without "more" or
        // "bonus" (e.g. "Armorer specialty Agents gain 20% Fire DMG"). The
        // value sits before the Attribute, so the generic keyword match below
        // would drop it.
        const qualifiedDmgMatch = seg.match(
          /(\d+(?:\.\d+)?)%\s+(?:(\w+)\s+)?DMG\b/i
        )
        if (qualifiedDmgMatch?.[2]) {
          const qAttr = matchAttribute(qualifiedDmgMatch[2])
          const qDmgType = matchQualifierDamageType(qualifiedDmgMatch[2])
          if (qAttr || qDmgType) {
            bonusStats.push({
              tag: {
                q: 'dmg_',
                qt: 'combat',
                ...(qAttr && { attribute: qAttr }),
                ...(qDmgType && {
                  damageType1: qDmgType as BonusStatTag['damageType1'],
                }),
              },
              value: Number(qualifiedDmgMatch[1]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // "<Attribute> DMG increases by N%" (e.g., "Physical DMG increases by 10%")
        const attrDmgIncMatch = seg.match(
          /(\w+)\s+DMG\s+(?:<[^>]+>)?increases?\s+by\s+(\d+(?:\.\d+)?)%/i
        )
        if (attrDmgIncMatch) {
          const attr = matchAttribute(attrDmgIncMatch[1])
          if (attr) {
            bonusStats.push({
              tag: { q: 'dmg_', qt: 'combat', attribute: attr },
              value: Number(attrDmgIncMatch[2]),
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            continue
          }
        }

        // One-time Energy restores are not a modeled regen rate, so they are
        // intentionally skipped (Decibels below are still captured).
        if (/restores?|recovers?/i.test(seg) && /\d+\s*Energy/i.test(seg))
          continue

        // "recover N additional Decibels"
        const decibelRecoverMatch = seg.match(
          /recovers?\s+(?:all\s+squad\s+members['']?\s+)?(?:an?\s+)?(?:additional\s+)?(\d+)\s+(?:additional\s+)?Decibels?/i
        )
        if (decibelRecoverMatch) {
          bonusStats.push({
            tag: { q: 'enerRegen_', qt: 'combat' },
            value: Number(decibelRecoverMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "restores N Decibels"
        const decibelRestoreMatch = seg.match(/restores?\s+(\d+)\s+Decibels?/i)
        if (decibelRestoreMatch) {
          bonusStats.push({
            tag: { q: 'enerRegen_', qt: 'combat' },
            value: Number(decibelRestoreMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "gain N points of Anomaly Proficiency"
        const anomProfGainMatch = seg.match(
          /gain\s+(\d+)\s+points?\s+of\s+Anomaly\s+Proficiency/i
        )
        if (anomProfGainMatch) {
          bonusStats.push({
            tag: { q: 'anomProf', qt: 'combat' },
            value: Number(anomProfGainMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "increases Anomaly Proficiency by N points"
        const anomProfIncMatch = seg.match(
          /(?:increases?|increased)\s+(?:Agent(?:'s)?\s+)?Anomaly\s+Proficiency\s+by\s+(\d+)\s+points?/i
        )
        if (anomProfIncMatch) {
          bonusStats.push({
            tag: { q: 'anomProf', qt: 'combat' },
            value: Number(anomProfIncMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "increases Agent's Anomaly Proficiency by N"
        const anomProfIncMatch2 = seg.match(
          /(?:increases?|increased)\s+(?:Agent(?:'s)?\s+)?Anomaly\s+Proficiency\s+by\s+(\d+)(?:\s|$|\.|,)/i
        )
        if (anomProfIncMatch2) {
          bonusStats.push({
            tag: { q: 'anomProf', qt: 'combat' },
            value: Number(anomProfIncMatch2[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "Anomaly Proficiency increases by N"
        const anomProfIncMatch3 = seg.match(
          /Anomaly\s+Proficiency\s+(?:<[^>]+>)?increases?\s+by\s+(\d+)(?:\s|$|\.|,)/i
        )
        if (anomProfIncMatch3) {
          bonusStats.push({
            tag: { q: 'anomProf', qt: 'combat' },
            value: Number(anomProfIncMatch3[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "Anomaly Proficiency by N"
        const anomProfIncMatch4 = seg.match(
          /Anomaly\s+Proficiency\s+(?:<[^>]+>)?by\s+(\d+)(?:\s|$|\.|,)/i
        )
        if (anomProfIncMatch4) {
          bonusStats.push({
            tag: { q: 'anomProf', qt: 'combat' },
            value: Number(anomProfIncMatch4[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // "recovers N additional Decibels"
        const decibelMatch = seg.match(
          /recovers?\s+(?:all\s+squad\s+members['']?\s+)?(?:an?\s+)?(?:additional\s+)?(\d+)\s+(?:additional\s+)?Decibels?/i
        )
        if (decibelMatch) {
          bonusStats.push({
            tag: { q: 'enerRegen_', qt: 'combat' },
            value: Number(decibelMatch[1]),
            ...(conditional && { conditional: true }),
            ...(specialty && { specialty }),
          })
          continue
        }

        // Try to find a stat keyword at the start of the segment (longest first for specificity)
        let found = false
        const sortedKeywords = Object.entries(statKeywords).sort(
          (a, b) => b[0].length - a[0].length
        )
        for (const [kw, statKey] of sortedKeywords) {
          if (!seg.startsWith(kw)) continue

          const pctMatch = seg.match(/(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%/)
          if (pctMatch) {
            const value = pctMatch[2]
              ? Number(pctMatch[2])
              : Number(pctMatch[1])
            const isEnemy = enemyStatKeys.has(statKey)
            if (isEnemy) {
              enemyStats.push({
                tag: { q: statKey as EnemyStatsTag['q'] },
                value,
                ...(conditional && { conditional: true }),
              })
            } else {
              bonusStats.push({
                tag: {
                  q: statKey as BonusStatTag['q'],
                  qt: 'combat',
                  ...(!percentageStats.has(statKey) && matchAttribute(seg)
                    ? { attribute: matchAttribute(seg) }
                    : {}),
                  ...(matchDamageType(seg) && {
                    damageType1: matchDamageType(
                      seg
                    ) as BonusStatTag['damageType1'],
                  }),
                },
                value,
                ...(conditional && { conditional: true }),
                ...(specialty && { specialty }),
              })
            }
            found = true
            break
          }

          // Flat value (e.g., "Anomaly Proficiency increases by 40")
          const flatMatch = seg.match(
            /(?:by|pts|points)\s+(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?/
          )
          if (flatMatch) {
            const value = flatMatch[2]
              ? Number(flatMatch[2])
              : Number(flatMatch[1])
            bonusStats.push({
              tag: {
                q: statKey as BonusStatTag['q'],
                qt: 'combat',
                ...(matchAttribute(seg) && {
                  attribute: matchAttribute(seg)!,
                }),
              },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            found = true
            break
          }
        }
        if (found) continue

        // Try to find a stat keyword anywhere in the segment (longest first for specificity)
        for (const [kw, statKey] of sortedKeywords) {
          if (!seg.includes(kw)) continue

          const pctMatch = seg.match(/(\d+(?:\.\d+)?)(?:%\/(\d+(?:\.\d+)?))?%/)
          if (pctMatch) {
            const value = pctMatch[2]
              ? Number(pctMatch[2])
              : Number(pctMatch[1])
            const isEnemy = enemyStatKeys.has(statKey)
            if (isEnemy) {
              enemyStats.push({
                tag: { q: statKey as EnemyStatsTag['q'] },
                value,
                ...(conditional && { conditional: true }),
              })
            } else {
              bonusStats.push({
                tag: {
                  q: statKey as BonusStatTag['q'],
                  qt: 'combat',
                  ...(!percentageStats.has(statKey) && matchAttribute(seg)
                    ? { attribute: matchAttribute(seg) }
                    : {}),
                  ...(matchDamageType(seg) && {
                    damageType1: matchDamageType(
                      seg
                    ) as BonusStatTag['damageType1'],
                  }),
                },
                value,
                ...(conditional && { conditional: true }),
                ...(specialty && { specialty }),
              })
            }
            found = true
            break
          }

          // Flat value
          const flatMatch = seg.match(
            /(?:by|pts|points)\s+(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?/
          )
          if (flatMatch) {
            const value = flatMatch[2]
              ? Number(flatMatch[2])
              : Number(flatMatch[1])
            bonusStats.push({
              tag: {
                q: statKey as BonusStatTag['q'],
                qt: 'combat',
                ...(matchAttribute(seg) && {
                  attribute: matchAttribute(seg)!,
                }),
              },
              value,
              ...(conditional && { conditional: true }),
              ...(specialty && { specialty }),
            })
            found = true
            break
          }
        }
        if (found) continue

        // Skip unmappable stats
        if (
          /Miasma Shield/i.test(seg) ||
          /Decibel Generation Rate/i.test(seg) ||
          /Energy generation rate/i.test(seg) ||
          /Energy and Adrenaline Generation Rate/i.test(seg) ||
          /Stun recovery speed/i.test(seg)
        )
          continue
      }

      // Apply stack multiplier to all stats parsed from this sentence.
      // One-time restores (Energy/Decibels) never scale with stacks.
      const scaleStacks = (mult: number) => {
        for (let i = bonusStatsBefore; i < bonusStats.length; i++)
          if (bonusStats[i].tag.q !== 'enerRegen_') bonusStats[i].value *= mult
        for (let i = enemyStatsBefore; i < enemyStats.length; i++)
          enemyStats[i].value *= mult
      }
      if (stackMult > 1) {
        scaleStacks(stackMult)
      } else if (
        descCap > 1 &&
        /each stack|every stack|per stack/i.test(sentence)
      ) {
        // Per-stack value with the cap stated in another sentence/bullet
        // (e.g. "...up to a maximum of 4 stacks. For each stack... CRIT
        // DMG is increased by 25%") → use max-stack value.
        scaleStacks(descCap)
      }
    }
  }

  return { bonusStats, enemyStats }
}
