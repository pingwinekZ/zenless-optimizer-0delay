import { z } from 'zod'

/**
 * Keys exported by the packet capture's top-level `materials` object.
 * Missing keys mean the capture has not seen that item yet; they must not be
 * treated as a zero balance by importers.
 */
export const capturedMaterialKeys = [
  'dennies',
  'moldedPlatingAgent',
  'crystallizedPlatingAgent',
  'etherPlatingAgent',
  'hifiMasterCopy',
] as const

export type CapturedMaterialKey = (typeof capturedMaterialKeys)[number]

const capturedCountSchema = z.number().int().min(0).optional().catch(undefined)

export const capturedMaterialsSchema = z.object({
  dennies: capturedCountSchema,
  moldedPlatingAgent: capturedCountSchema,
  crystallizedPlatingAgent: capturedCountSchema,
  etherPlatingAgent: capturedCountSchema,
  hifiMasterCopy: capturedCountSchema,
})

export type CapturedMaterials = {
  dennies?: number
  moldedPlatingAgent?: number
  crystallizedPlatingAgent?: number
  etherPlatingAgent?: number
  hifiMasterCopy?: number
}

/** Parse a raw `materials` payload, dropping absent or invalid fields. */
export function parseCapturedMaterials(
  value: unknown
): CapturedMaterials | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return undefined
  const raw = value as Record<string, unknown>
  const result: CapturedMaterials = {}
  for (const key of capturedMaterialKeys) {
    const count = raw[key]
    if (typeof count === 'number' && Number.isInteger(count) && count >= 0)
      result[key] = count
  }
  return capturedMaterialKeys.some((key) => result[key] !== undefined)
    ? result
    : undefined
}

/** Overlay only the fields present in `update` onto `base`. */
export function mergeCapturedMaterials(
  base: CapturedMaterials | undefined,
  update: CapturedMaterials | undefined
): CapturedMaterials {
  const result: CapturedMaterials = { ...(base ?? {}) }
  if (update) {
    for (const key of capturedMaterialKeys) {
      const count = update[key]
      if (count !== undefined) result[key] = count
    }
  }
  return result
}
