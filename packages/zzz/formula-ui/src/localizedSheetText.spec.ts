import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sliceBetween } from '@zenless-optimizer/zzz/i18n'
import { describe, expect, it } from 'vitest'

/**
 * Guards the localized game text that buff rows reference from the generated
 * locale files (`char_*_gen`, `wengine_*_gen`, `disc_*_gen`).
 *
 * Three things can silently break when a datamine refresh rewrites a
 * description:
 *
 * 1. `GameDescSlice` looks its `from`/`to` markers up with `indexOf` and
 *    renders `null` when either is missing, so a reworded sentence leaves the
 *    buff row without its description.
 * 2. A `desc` object can be flattened into a single string (or vice versa),
 *    leaving `key18` pointing at `mindscapes.6.desc.3` when only
 *    `mindscapes.6.desc` exists.
 * 3. A paragraph index can fall off the end of a description that lost a
 *    paragraph.
 *
 * The sheets are scanned as source (the props are built from hooks and
 * per-character consts, so they cannot be imported as plain data) and the same
 * lookup/slice logic is replayed against the locale JSON. When this fails after
 * `gen-file`, fix the markers/`key18` in the sheet, not the test.
 */

const SRC = import.meta.dir
const GEN_LOCALES = join(SRC, '../../dm-localization/src/assets/locales/en')
const BASE_LOCALES = join(SRC, '../../localization/src/assets/locales/en')

/** W-Engines expose 5 modification phases (`phaseDescs.0` … `phaseDescs.4`). */
const WENGINE_PHASES = 5

type SheetKind = 'char' | 'wengine' | 'disc'

type SheetCtx = {
  file: string
  src: string
  key: string
  kind: SheetKind
}

const SHEET_DIRS: { dir: string; kind: SheetKind }[] = [
  { dir: 'char/sheets', kind: 'char' },
  { dir: 'wengine/sheets', kind: 'wengine' },
  { dir: 'disc/sheets', kind: 'disc' },
]

const localeCache = new Map<string, unknown>()

function locale(dir: string, ns: string): unknown {
  const cacheKey = `${dir}/${ns}`
  if (!localeCache.has(cacheKey)) {
    let data: unknown
    try {
      data = JSON.parse(readFileSync(`${dir}/${ns}.json`, 'utf8'))
    } catch {
      data = undefined
    }
    localeCache.set(cacheKey, data)
  }
  return localeCache.get(cacheKey)
}

/** i18next-style dotted lookup that never indexes into strings. */
function getPath(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, part) => {
    if (node === null || typeof node !== 'object') return undefined
    return (node as Record<string, unknown>)[part]
  }, root)
}

/**
 * Reads the source text of `name="…"` or `name={…}` from a JSX tag, balancing
 * braces so template literals such as `` key18={`core.desc.${level}.1`} ``
 * are captured whole.
 */
function readAttr(tag: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}=("|\\{)`).exec(tag)
  if (!match) return undefined
  const open = match.index + match[0].length - 1
  if (tag[open] === '"') {
    const end = tag.indexOf('"', open + 1)
    return end < 0 ? undefined : `"${tag.slice(open + 1, end)}"`
  }
  let depth = 0
  let quote: string | null = null
  for (let i = open; i < tag.length; i++) {
    const char = tag[i]!
    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) return tag.slice(open + 1, i).trim()
    }
  }
  return undefined
}

function literal(expr: string): string | undefined {
  const match = /^(["'`])([\s\S]*)\1$/.exec(expr.trim())
  return match?.[2]
}

function coreLevels(ctx: SheetCtx): string[] {
  const core = getPath(locale(GEN_LOCALES, `char_${ctx.key}_gen`), 'core.desc')
  return core !== null && typeof core === 'object' ? Object.keys(core) : []
}

/**
 * Resolves a sheet prop expression to the concrete key(s) it can take.
 *
 * Supported shapes (all of the current sheets):
 * - string literals and template literals (`${key}`, `${coreLevel}`,
 *   `${char?.core ?? 0}` expand to one key per core level)
 * - `useCoreKey(n)` / `usePotentialDescKey(…, key)` helpers
 * - `const` identifiers declared earlier in the file
 */
function resolveExpr(
  ctx: SheetCtx,
  expr: string,
  before: number,
  depth = 0
): string[] {
  const trimmed = expr.trim()
  if (depth > 5) throw new Error(`expression nests too deeply: ${trimmed}`)

  const asLiteral = literal(trimmed)
  if (asLiteral !== undefined) {
    if (!trimmed.startsWith('`')) return [asLiteral]
    const withKey = asLiteral.replace(/\$\{key\}/g, ctx.key)
    if (!/\$\{/.test(withKey)) return [withKey]
    const coreVar = /\$\{(?:char\?\.core \?\? 0|coreLevel)\}/g
    if (!coreVar.test(withKey)) {
      throw new Error(`unrecognized template: ${trimmed}`)
    }
    return coreLevels(ctx).map((level) => withKey.replace(coreVar, level))
  }

  const coreKey = /^useCoreKey\((\d+)\)$/.exec(trimmed)
  if (coreKey) {
    return coreLevels(ctx).map((level) => `core.desc.${level}.${coreKey[1]}`)
  }

  const potential = /^usePotentialDescKey\([\s\S]*?,\s*([^,]+)\)$/.exec(trimmed)
  if (potential) return resolveExpr(ctx, potential[1]!, before, depth + 1)

  if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
    const decl = new RegExp(`const ${trimmed}\\b\\s*=\\s*([^\\n]+)`, 'g')
    let last: RegExpExecArray | null = null
    for (let m = decl.exec(ctx.src); m; m = decl.exec(ctx.src)) {
      if (m.index > before) break
      last = m
    }
    if (!last) throw new Error(`cannot resolve identifier ${trimmed}`)
    const rhs = last[1]!
      .replace(/;$/, '')
      .replace(/\s*\/\/.*$/, '')
      .trim()
    return resolveExpr(ctx, rhs, last.index, depth + 1)
  }

  throw new Error(`unrecognized expression: ${trimmed}`)
}

/** Expands the dynamic `chg`/`ch` keys that cannot be written as literals. */
function expandDynamicKey(ctx: SheetCtx, raw: string): string[] | undefined {
  if (/^phaseDescs\.\$\{\s*phase\s*-\s*1\s*\}$/.test(raw)) {
    return Array.from({ length: WENGINE_PHASES }, (_, i) => `phaseDescs.${i}`)
  }
  const slot = /^teammateSlot_\.\$\{\s*value\s*\}$/.exec(raw)
  if (slot) {
    const slots = getPath(
      locale(BASE_LOCALES, `char_${ctx.key}`),
      'teammateSlot_'
    )
    if (slots === null || typeof slots !== 'object') return undefined
    return Object.keys(slots).map((value) => `teammateSlot_.${value}`)
  }
  return undefined
}

function checkSource(ctx: SheetCtx): string[] {
  const problems: string[] = []
  const at = (index: number) =>
    `${ctx.file}:${ctx.src.slice(0, index).split('\n').length}`
  const line = (index: number) => ctx.src.slice(0, index).split('\n').length

  // 1. Buff description slices (`GameDescSlice`).
  for (const match of ctx.src.matchAll(/<GameDescSlice[\s\S]*?\/>/g)) {
    const where = at(match.index)
    const tag = match[0]
    try {
      const nsExpr = readAttr(tag, 'ns')
      const keyExpr = readAttr(tag, 'key18')
      const fromExpr = readAttr(tag, 'from')
      const toExpr = readAttr(tag, 'to')
      if (!nsExpr || !keyExpr || !fromExpr || !toExpr) {
        problems.push(`${where}: missing ns/key18/from/to`)
        continue
      }
      const exact = /(?:^|\s)toExact(?:\s|=|\/|$)/.test(tag)
      const namespaces = resolveExpr(ctx, nsExpr, match.index)
      const keys = resolveExpr(ctx, keyExpr, match.index)
      const froms = resolveExpr(ctx, fromExpr, match.index)
      const tos = resolveExpr(ctx, toExpr, match.index)
      for (const ns of namespaces) {
        const data = locale(GEN_LOCALES, ns)
        for (const key18 of keys) {
          const text = getPath(data, key18)
          if (typeof text !== 'string') {
            problems.push(
              `${where}: ${ns}:${key18} is ${
                text === undefined ? 'missing' : typeof text
              }`
            )
            continue
          }
          for (const from of froms) {
            for (const to of tos) {
              if (sliceBetween(text, from, to, { exact }) === undefined) {
                problems.push(
                  `${where}: ${ns}:${key18} cannot slice between "${from}" and "${to}"${exact ? ' (exact)' : ''}`
                )
              }
            }
          }
        }
      }
    } catch (error) {
      problems.push(`${where}: ${(error as Error).message}`)
    }
  }

  // 2. Every `chg`/`ch` key used by the sheet exists in its locale file.
  //    `chg` reads the generated game text, `ch` the hand-written sheet text.
  for (const match of ctx.src.matchAll(/\b(chg|ch)\(\s*([`'"])([\s\S]*?)\2/g)) {
    const fn = match[1]!
    const raw = match[3]!
    const where = at(match.index)
    const [dir, ns] =
      fn === 'chg'
        ? [GEN_LOCALES, `${ctx.kind}_${ctx.key}_gen`]
        : [BASE_LOCALES, `${ctx.kind}_${ctx.key}`]
    if (raw.includes('${')) {
      const expanded = expandDynamicKey(ctx, raw)
      if (!expanded) {
        problems.push(`${where}: unrecognized dynamic ${fn} key: ${raw}`)
        continue
      }
      for (const key of expanded) {
        if (getPath(locale(dir, ns), key) === undefined) {
          problems.push(`${where}: missing ${ns}:${key}`)
        }
      }
      continue
    }
    if (getPath(locale(dir, ns), raw) === undefined) {
      problems.push(`${where}: missing ${ns}:${raw}`)
    }
  }

  // 3. Paragraph indices used by `SkillGameDesc` / `CoreGameDesc`.
  for (const match of ctx.src.matchAll(/paragraph=\{(\d+)\}/g)) {
    const where = `${ctx.file}:${line(match.index)}`
    const tagStart = ctx.src.lastIndexOf('<', match.index)
    const tagName = /^<([A-Za-z][\w.]*)/.exec(ctx.src.slice(tagStart))?.[1]
    if (!tagName) {
      problems.push(`${where}: paragraph without a host tag`)
      continue
    }
    const tagEnd = ctx.src.indexOf('>', match.index)
    const tag = ctx.src.slice(tagStart, tagEnd + 1)
    const paragraph = Number(match[1])
    try {
      if (tagName === 'SkillGameDesc') {
        const nsExpr = readAttr(tag, 'ns')
        const keyExpr = readAttr(tag, 'key18')
        if (!nsExpr || !keyExpr) {
          problems.push(`${where}: SkillGameDesc without ns/key18`)
          continue
        }
        for (const ns of resolveExpr(ctx, nsExpr, tagStart)) {
          const data = locale(GEN_LOCALES, ns)
          for (const key18 of resolveExpr(ctx, keyExpr, tagStart)) {
            const value = getPath(data, key18)
            if (value === undefined) {
              problems.push(`${where}: missing ${ns}:${key18}`)
            } else if (
              typeof value === 'object' &&
              value !== null &&
              (value as Record<string, unknown>)[paragraph] === undefined
            ) {
              problems.push(
                `${where}: ${ns}:${key18} has no paragraph ${paragraph}`
              )
            }
          }
        }
      } else if (
        tagName === 'CoreGameDesc' ||
        /CoreDescription$/.test(tagName)
      ) {
        for (const level of coreLevels(ctx)) {
          const key18 = `core.desc.${level}.${paragraph}`
          const value = getPath(
            locale(GEN_LOCALES, `char_${ctx.key}_gen`),
            key18
          )
          if (typeof value !== 'string') {
            problems.push(`${where}: missing char_${ctx.key}_gen:${key18}`)
          }
        }
      } else {
        problems.push(`${where}: unrecognized paragraph host <${tagName}>`)
      }
    } catch (error) {
      problems.push(`${where}: ${(error as Error).message}`)
    }
  }

  return problems
}

function sheetFiles(dir: string): string[] {
  return readdirSync(join(SRC, dir)).filter(
    (file) => file.endsWith('.tsx') && file !== 'index.tsx'
  )
}

function checkSheet(dir: string, kind: SheetKind, file: string): string[] {
  const src = readFileSync(join(SRC, dir, file), 'utf8')
  const key =
    /const key:\s*(?:CharacterKey|WengineKey|DiscSetKey)\s*=\s*'([^']+)'/.exec(
      src
    )?.[1]
  if (!key) return [`${dir}/${file}: could not find \`const key\``]
  return checkSource({ file: `${dir}/${file}`, src, key, kind })
}

for (const { dir, kind } of SHEET_DIRS) {
  describe(`${kind} sheet game text`, () => {
    for (const file of sheetFiles(dir)) {
      it(`${file} resolves every localized description`, () => {
        expect(checkSheet(dir, kind, file)).toEqual([])
      })
    }
  })
}

describe('checker', () => {
  const ctx = (src: string): SheetCtx => ({
    file: 'Fixture.tsx',
    src,
    key: 'Kafka',
    kind: 'char',
  })

  it('flags a slice whose markers no longer match', () => {
    const problems = checkSource(
      ctx(
        [
          "const key: CharacterKey = 'Kafka'",
          'const sheet = (',
          '  <GameDescSlice',
          '    ns="char_Kafka_gen"',
          '    key18="mindscapes.1.desc"',
          '    from="no longer here"',
          '    to="she gains 10 Energy"',
          '  />',
          ')',
        ].join('\n')
      )
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('cannot slice between')
  })

  it('flags a key18 that points into a flattened description', () => {
    const problems = checkSource(
      ctx(
        [
          "const key: CharacterKey = 'Kafka'",
          'const sheet = (',
          '  <GameDescSlice',
          '    ns="char_Kafka_gen"',
          '    key18="mindscapes.1.desc.0"',
          '    from="Disorder"',
          '    to="25%"',
          '  />',
          ')',
        ].join('\n')
      )
    )
    expect(problems).toEqual([
      'Fixture.tsx:3: char_Kafka_gen:mindscapes.1.desc.0 is missing',
    ])
  })

  it('flags a paragraph index past the end of a description', () => {
    const problems = checkSource(
      ctx(
        [
          "const key: CharacterKey = 'Kafka'",
          'const sheet = (',
          '  <SkillGameDesc',
          '    ns="char_Kafka_gen"',
          '    key18="core.desc.0"',
          '    paragraph={9}',
          '  />',
          ')',
        ].join('\n')
      )
    )
    expect(problems).toEqual([
      'Fixture.tsx:6: char_Kafka_gen:core.desc.0 has no paragraph 9',
    ])
  })
})
