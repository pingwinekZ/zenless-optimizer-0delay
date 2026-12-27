import type { TriageOverride } from '@zenless-optimizer/zzz/db'
import type { CSSProperties } from 'react'
import type { QualityTier } from '../scoring/discQuality'
import type { TriageBucket } from './triage/engine'

/** Catppuccin Mocha palette, used for triage pills and accents. */
export const catppuccin = {
  rosewater: '#f5e0dc',
  flamingo: '#f2cdcd',
  pink: '#f5c2e7',
  mauve: '#cba6f7',
  red: '#f38ba8',
  maroon: '#eba0ac',
  peach: '#fab387',
  yellow: '#f9e2af',
  green: '#a6e3a1',
  teal: '#94e2d5',
  sky: '#89dceb',
  sapphire: '#74c7ec',
  blue: '#89b4fa',
  lavender: '#b4befe',
  text: '#cdd6f4',
  subtext1: '#bac2de',
  subtext0: '#a6adc8',
  overlay2: '#9399b2',
  overlay1: '#7f849c',
  overlay0: '#6c7086',
  surface2: '#585b70',
  surface1: '#45475a',
  surface0: '#313244',
  base: '#1e1e2e',
  mantle: '#181825',
  crust: '#11111b',
} as const

export type CatColor = keyof typeof catppuccin

export const bucketCatColor: Record<TriageBucket, CatColor> = {
  lock: 'green',
  unlock: 'blue',
  discard: 'red',
  keep: 'overlay2',
  protected: 'peach',
}

export const qualityTierCatColor: Record<QualityTier, CatColor> = {
  prime: 'yellow',
  solid: 'mauve',
  filler: 'sapphire',
  fodder: 'overlay1',
}

export const overrideCatColor: Record<
  Exclude<TriageOverride, 'auto' | undefined>,
  CatColor
> = {
  keep: 'overlay2',
  lock: 'green',
  discard: 'red',
}

export function catHex(color: CatColor) {
  return catppuccin[color]
}

type CssVars = CSSProperties & Record<`--${string}`, string | number>

/** Badge pill tint in Catppuccin colors. `solid` fills the whole pill. */
export function catBadgeStyle(color: CatColor, solid = false): CSSProperties {
  const hex = catppuccin[color]
  const style: CssVars = solid
    ? {
        '--badge-bg': hex,
        '--badge-color': catppuccin.crust,
        '--badge-bd': `1px solid ${hex}`,
      }
    : {
        '--badge-bg': `${hex}26`,
        '--badge-color': hex,
        '--badge-bd': `1px solid ${hex}55`,
      }
  return style
}

/** Chip pill tint. Unchecked chips stay neutral; checked chips use the tint. */
export function catChipStyle(color: CatColor): CSSProperties {
  const hex = catppuccin[color]
  const style: CssVars = {
    '--chip-bg': `${hex}2e`,
    '--chip-color': hex,
    '--chip-hover': `${hex}45`,
    '--chip-bd': `1px solid ${hex}80`,
  }
  return style
}
