import type { AssetDataType } from '@zenless-optimizer/zzz/assets-data'
import type {
  CharacterKey,
  DiscSetKey,
  FactionKey,
  Raritykey,
  SpecialityKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import commonImages from './common'
import faction from './common/faction'
import mindscape from './common/mindscape'
import phases from './common/phases'
import rarity from './common/rarity'
import skill from './common/skill'
import speciality from './common/speciality'
import chars from './gen/chars'
import discs from './gen/discs'
import monsters from './gen/monsters'
import wengines from './gen/wengines'

type CommonImagesKey = 'discDrive'
export type WenginePhaseKey =
  | 'p1'
  | 'p2'
  | 'p3'
  | 'p4'
  | 'p5'
  | 'singlePhase'
  | 'singleNonPhase'

export function characterAsset(
  ck: CharacterKey,
  asset: keyof AssetDataType['chars'][CharacterKey]
) {
  // Agents can be missing art (e.g. beta agents without an InterKnot avatar),
  // in which case the generated index has no entry for it.
  const data = chars[ck] as
    | Partial<Record<keyof AssetDataType['chars'][CharacterKey], string>>
    | undefined
  return (data?.[asset] ?? '') as string
}

/** Always returns the big w-engine image. */
export function wengineAsset(wk: WengineKey): string {
  return (wengines[wk]?.big ?? '') as string
}

/** Returns the boss monster image, or '' if it was not downloaded. */
export function monsterAsset(name: string): string {
  return ((monsters as Record<string, string>)[name] ?? '') as string
}

export function wenginePhaseIcon(pk: WenginePhaseKey) {
  return pk ? phases[pk] : ''
}

export function discDefIcon(setKey: DiscSetKey) {
  return setKey ? (discs[setKey]?.circle ?? '') : ''
}

export function specialityDefIcon(profKey: SpecialityKey) {
  return profKey ? speciality[profKey] : ''
}

export function rarityDefIcon(rarityKey: Raritykey) {
  return rarityKey ? rarity[rarityKey] : ''
}

export function factionDefIcon(factionKey: FactionKey) {
  return factionKey
    ? ((faction as Record<string, string>)[factionKey] ?? '')
    : ''
}

export function commonDefIcon(key: keyof typeof skill) {
  return key ? skill[key] : ''
}

export function commonDefImages(key: CommonImagesKey) {
  return key ? commonImages[key] : ''
}

export function mindscapeDefIcon(ms: 1 | 2 | 3 | 4 | 5 | 6) {
  return ms ? mindscape[`m${ms}`] : ''
}
