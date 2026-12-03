import type { PromiseExecutor } from '@nx/devkit'
import { workspaceRoot } from '@nx/devkit'
import { dumpFile } from '@zenless-optimizer/common/pipeline'
import { objMap } from '@zenless-optimizer/common/util'
import type {
  CharacterKey,
  DiscSetKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import {
  charactersDetailedJSONData,
  discsDetailedJSONData,
  wengineDetailedJSONData,
} from '@zenless-optimizer/zzz/dm'
import type { GenAssetsDataExecutorSchema } from './schema'

export type AssetData = {
  discs: Record<
    DiscSetKey,
    {
      circle: string
      cd_s: string
      cd_a: string
      cd_b: string
    }
  >
  chars: Record<
    CharacterKey,
    {
      full: string
      circle: string
      general: string
      select: string
      interknot: string
    }
  >
  wengines: Record<
    WengineKey,
    {
      big: string
    }
  >
}

/**
 * Agents whose InterKnot avatar in the game data isn't the one to use.
 * Sunbringer has three InterKnot icons (IconInterKnotRole1601/1602/1603); the
 * data references 1603, but 1601 is the avatar used across the app.
 */
const interknotIconOverrides: Partial<Record<CharacterKey, string>> = {
  Sunbringer: 'IconInterKnotRole1601.png',
}

const runExecutor: PromiseExecutor<GenAssetsDataExecutorSchema> = async (
  options
) => {
  console.log('Executor ran for GenAssetsData', options)
  const assetData: AssetData = {
    discs: objMap(discsDetailedJSONData, ({ icon }) => {
      const strKey = icon.match(/Suit([^/]+)\.png/)?.[1]
      if (!strKey) throw Error(`Failed to parse disc icon name: ${icon}`)
      return {
        circle: `Suit${strKey}.png`,
        cd_s: `ItemSuit${strKey}_S.png`,
        cd_a: `ItemSuit${strKey}_A.png`,
        cd_b: `ItemSuit${strKey}_B.png`,
      }
    }),

    chars: objMap(
      charactersDetailedJSONData,
      ({ icon, interknotIcon }, key) => {
        // Newer agents use the full 4-digit id in the icon name (IconRole1601),
        // older ones use a 2-digit sprite id (IconRole01).
        const strKey = icon.match(/IconRole(\d+)$/)?.[1]
        if (!strKey) throw Error(`Failed to parse character icon name: ${icon}`)
        return {
          full: `IconRole${strKey}.png`,
          circle: `IconRoleCircle${strKey}.png`,
          general: `IconRoleGeneral${strKey}.png`,
          select: `IconRoleSelect${strKey}.png`,
          // Unreleased agents have no InterKnot avatar yet.
          interknot:
            interknotIconOverrides[key] ??
            (interknotIcon
              ? `${interknotIcon}.png`
              : `IconInterKnotRole00${strKey.slice(-2)}.png`),
        }
      }
    ),
    wengines: objMap(wengineDetailedJSONData, ({ icon }) => {
      const strKey = icon.match(/([^/]+)\.png/)?.[1]
      if (!strKey) throw Error(`Failed to parse wengine icon name: ${icon}`)
      return {
        big: `${strKey}Big.png`,
      }
    }),
  } as const

  // Dump out the asset List.
  dumpFile(
    `${workspaceRoot}/packages/zzz/assets-data/src/AssetsData_gen.json`,
    assetData
  )

  return {
    success: true,
  }
}

export default runExecutor
