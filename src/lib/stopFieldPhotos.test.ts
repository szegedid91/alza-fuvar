import { describe, expect, it } from 'vitest'
import { countFieldPhotos, fieldPhotoList, fieldShort, groupFieldPhotos } from './stopFieldPhotos'

const row = (id: string, stop: string, field: string, path: string | null = `p/${id}.jpg`) => ({ id, stop_id: stop, field, storage_path: path })

describe('eltérés-fotók a Box-lapon', () => {
  it('megállónként és eltérés-fajtánként csoportosít', () => {
    const g = groupFieldPhotos([row('1', 's1', 'oversize'), row('2', 's1', 'oversize'), row('3', 's1', 'invalid_code'), row('4', 's2', 'nf')])
    expect(Object.keys(g)).toEqual(['s1', 's2'])
    expect(g.s1.oversize.map((p) => p.id)).toEqual(['1', '2'])
    expect(g.s1.invalid_code).toHaveLength(1)
    expect(countFieldPhotos(g.s1)).toBe(3)
    expect(countFieldPhotos(undefined)).toBe(0)
  })
  it('a lista a számlálók sorrendjét követi, rövid névvel, a feltöltetlen kép nélkül', () => {
    const g = groupFieldPhotos([row('1', 's1', 'invalid_code'), row('2', 's1', 'oversize'), row('3', 's1', 'oversize', null)])
    expect(fieldPhotoList(g.s1)).toEqual([
      { field: 'oversize', short: 'Túlméretes', path: 'p/2.jpg', id: '2' },
      { field: 'invalid_code', short: 'ÉK', path: 'p/1.jpg', id: '1' },
    ])
    expect(fieldPhotoList(undefined)).toEqual([])
  })
  it('ismeretlen fajta a saját kulcsával látszik', () => {
    expect(fieldShort('valami')).toBe('valami')
    expect(fieldShort('nf')).toBe('NF')
  })
})
