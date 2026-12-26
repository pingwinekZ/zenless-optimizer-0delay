import type { CapturedMaterials } from '@zenless-optimizer/zzz/schema'
import type { IDisc } from '@zenless-optimizer/zzz/zood'

export const zzzSource = 'Zenless Optimizer' as const
export const zzzFormat = 'ZZZ' as const

export type IZenlessObjectDescription = {
  format: string
  source: string
  version: 1
  discs?: IDisc[]
  /** Captured Dennies, Plating Agent and Hi-Fi balances, when present. */
  materials?: CapturedMaterials
}
export interface IZZZDatabase extends IZenlessObjectDescription {
  version: 1
  dbVersion: number
  source: typeof zzzSource
  // buildSettings?: Array<BuildSetting & { id: string }>
  [zzzSettingsKey: string]: unknown
}
