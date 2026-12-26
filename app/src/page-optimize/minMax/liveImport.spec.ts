import {
  mergeCapturedMaterials,
  parseCapturedMaterials,
} from '@zenless-optimizer/zzz/schema'
import { zoodHasDiscUids } from '@zenless-optimizer/zzz/websocket/useLiveImport'

describe('zoodHasDiscUids', () => {
  it('accepts a non-empty payload where every disc has a numeric uid', () => {
    expect(zoodHasDiscUids({ discs: [{ uid: 1 }, { uid: 2 }] })).toBe(true)
  })

  it('accepts an empty disc list so tune-only runs can start with no discs', () => {
    expect(zoodHasDiscUids({ discs: [] })).toBe(true)
  })

  it('rejects missing, non-array, or partially uid-less disc lists', () => {
    expect(zoodHasDiscUids(null)).toBe(false)
    expect(zoodHasDiscUids({})).toBe(false)
    expect(zoodHasDiscUids({ discs: null })).toBe(false)
    expect(zoodHasDiscUids({ discs: [{ uid: 1 }, {}] })).toBe(false)
    expect(zoodHasDiscUids({ discs: [{ uid: -1 }] })).toBe(false)
    expect(zoodHasDiscUids({ discs: [{ uid: '1' }] })).toBe(false)
  })
})

describe('live-import captured materials', () => {
  it('parses only non-negative integer material counts', () => {
    expect(
      parseCapturedMaterials({
        dennies: 1200,
        moldedPlatingAgent: 3,
        crystallizedPlatingAgent: -1,
        etherPlatingAgent: 1.5,
        hifiMasterCopy: '4',
        extra: 99,
      })
    ).toEqual({
      dennies: 1200,
      moldedPlatingAgent: 3,
    })
    expect(parseCapturedMaterials(null)).toBeUndefined()
    expect(parseCapturedMaterials([])).toBeUndefined()
    expect(parseCapturedMaterials({ dennies: -5 })).toBeUndefined()
    expect(parseCapturedMaterials({})).toBeUndefined()
  })

  it('merges updates without resetting keys omitted from a snapshot', () => {
    const previous = {
      dennies: 5000,
      etherPlatingAgent: 2,
      hifiMasterCopy: 3,
    }
    expect(mergeCapturedMaterials(previous, { dennies: 4000 })).toEqual({
      dennies: 4000,
      etherPlatingAgent: 2,
      hifiMasterCopy: 3,
    })
    expect(
      mergeCapturedMaterials(previous, {
        etherPlatingAgent: 0,
        hifiMasterCopy: 5,
      })
    ).toEqual({
      dennies: 5000,
      etherPlatingAgent: 0,
      hifiMasterCopy: 5,
    })
    expect(mergeCapturedMaterials(undefined, { dennies: 10 })).toEqual({
      dennies: 10,
    })
    expect(mergeCapturedMaterials(previous, undefined)).toEqual(previous)
  })
})
