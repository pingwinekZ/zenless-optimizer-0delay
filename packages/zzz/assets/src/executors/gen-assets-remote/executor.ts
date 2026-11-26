import { workspaceRoot } from '@nx/devkit'
import { generateIndexFromObj } from '@zenless-optimizer/common/pipeline'
import { crawlObject, layeredAssignment } from '@zenless-optimizer/common/util'
import { AssetData } from '@zenless-optimizer/zzz/assets-data'
import * as fs from 'fs'
import * as path from 'path'
import type { GenAssetsRemoteExecutorSchema } from './schema'

const URL_BASE = 'https://static.nanoka.cc/assets/zzz/'
const CONCURRENCY = 16
const DEST_PROJ_PATH = `${workspaceRoot}/packages/zzz/assets/src` as const
const CATEGORY_DIRS = ['chars', 'discs', 'wengines', 'monsters'] as const

/** Reads the boss monster image names used by the optimizer pages. */
function getMonsterNames(): string[] {
  const names = new Set<string>()
  const seasonFiles = ['shiyuSeasons_gen.json', 'daSeasons_gen.json'] as const
  for (const file of seasonFiles) {
    const seasonPath = `${workspaceRoot}/app/src/page-optimize/${file}`
    if (!fs.existsSync(seasonPath)) {
      console.warn('Cannot find season data', seasonPath)
      continue
    }
    const seasons = JSON.parse(fs.readFileSync(seasonPath, 'utf-8')) as Array<{
      rooms?: Array<{ bigMonster?: { image?: string } }>
      zones?: Array<{ monsterImage?: string }>
    }>
    for (const season of seasons) {
      for (const room of season.rooms ?? [])
        if (room.bigMonster?.image) names.add(room.bigMonster.image)
      for (const zone of season.zones ?? [])
        if (zone.monsterImage) names.add(zone.monsterImage)
    }
  }
  return [...names]
}

async function downloadFile(url: string, dest: string) {
  const res = await fetch(url)
  if (!res.ok) {
    console.warn('Failed to download', url, 'with status', res.status)
    return false
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
  return true
}

async function downloadWithConcurrency(tasks: Array<() => Promise<void>>) {
  let index = 0
  async function worker() {
    while (index < tasks.length) {
      const task = tasks[index++]
      await task()
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
}

/** Removes keys whose nested object ended up empty (all downloads failed). */
function pruneEmpty(obj: Record<string, unknown>) {
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object') {
      pruneEmpty(value as Record<string, unknown>)
      if (!Object.keys(value as Record<string, unknown>).length) delete obj[key]
    }
  }
  return obj
}

export default async function runExecutor(
  options: GenAssetsRemoteExecutorSchema
): Promise<{ success: boolean }> {
  console.log('Running Executor for GenAssetsRemote', options)

  // Start from a clean slate to remove stale files (e.g. old .png files)
  for (const dir of CATEGORY_DIRS) {
    fs.rmSync(`${DEST_PROJ_PATH}/gen/${dir}`, { recursive: true, force: true })
  }

  // Download all assets and collect the index structure.
  // AssetData entries are .png names, but the remote server serves .webp files.
  const assets: Array<{ keys: string[]; dest: string }> = []
  const downloadTasks: Array<() => Promise<void>> = []
  crawlObject(
    AssetData,
    [],
    (s) => typeof s === 'string',
    (filename: string, keys) => {
      const [category, key, assetName] = keys as [string, string, string]
      const url = `${URL_BASE}${filename.replace(/\.png$/, '.webp')}`
      const dest = `${DEST_PROJ_PATH}/gen/${category}/${key}/${assetName}.webp`
      assets.push({ keys: [category, key, assetName], dest })
      downloadTasks.push(() => downloadFile(url, dest))
    }
  )

  // Download boss monster images used by the Shiyu Defense / Deadly Assault pages.
  const monsterNames = getMonsterNames()
  for (const name of monsterNames) {
    const url = `${URL_BASE}Monster_${name}.webp`
    const dest = `${DEST_PROJ_PATH}/gen/monsters/${name}.webp`
    downloadTasks.push(() => downloadFile(url, dest))
  }

  await downloadWithConcurrency(downloadTasks)

  // Only register assets that actually downloaded, so the generated index never
  // imports a file that is missing on the CDN (e.g. beta agents without an
  // InterKnot avatar yet).
  const indexData: Record<string, unknown> = {}
  for (const { keys, dest } of assets) {
    if (fs.existsSync(dest)) layeredAssignment(indexData, keys, keys[2])
  }
  const monsters: Record<string, string> = {}
  for (const name of monsterNames) {
    if (fs.existsSync(`${DEST_PROJ_PATH}/gen/monsters/${name}.webp`))
      monsters[name] = name
  }
  if (Object.keys(monsters).length) indexData.monsters = monsters

  await generateIndexFromObj(
    pruneEmpty(indexData),
    `${DEST_PROJ_PATH}/gen`,
    'webp'
  )

  return { success: true }
}
