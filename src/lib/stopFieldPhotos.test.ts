import { describe, expect, it } from 'vitest'
import { countFieldPhotos, fieldBlob, fieldPhotoLine, fieldPhotoList, fieldShareOrder, fieldShort, forgetFieldBlob, groupFieldPhotos, localFieldShots, rememberFieldBlob, withGroupCards } from './stopFieldPhotos'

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

describe('eltérés-fotók küldése a csoportba', () => {
  it('fajtánként csoportosítva, a számlálók sorrendjében; a mentett és a helyben lévő kép nem duplázódik', () => {
    const g = groupFieldPhotos([row('1', 's1', 'do_not_place'), row('2', 's1', 'oversize'), row('3', 's1', 'do_not_place')])
    const list = fieldShareOrder(g.s1, [{ id: '3', field: 'do_not_place' }, { id: '9', field: 'oversize' }])
    expect(list).toEqual([{ id: '2', field: 'oversize' }, { id: '9', field: 'oversize' }, { id: '1', field: 'do_not_place' }, { id: '3', field: 'do_not_place' }])
    expect(fieldPhotoLine(list)).toBe('Eltérés-fotók: Túlméretes, nem fér be 2 db · Ne helyezd be 2 db')
    expect(fieldPhotoLine([])).toBeNull()
    expect(fieldShareOrder(undefined, [])).toEqual([])
  })
  it('a most készült kép megmarad a memóriában a megosztáshoz, törléskor kikerül', () => {
    const b = new Blob(['x'], { type: 'image/jpeg' })
    rememberFieldBlob('k1', 'sA', 'nf', b)
    rememberFieldBlob('k2', 'sB', 'nf', b)
    expect(fieldBlob('k1')).toBe(b)
    expect(localFieldShots('sA')).toEqual([{ id: 'k1', field: 'nf' }])
    forgetFieldBlob('k1')
    expect(fieldBlob('k1')).toBeNull()
    expect(localFieldShots('sA')).toEqual([])
    forgetFieldBlob('k2')
  })
})

describe('elválasztó kártyák a csoportba menő képek között', () => {
  const blob = (t: string) => new Blob([t], { type: 'image/jpeg' })
  it('fajtánként egy kártya, utána a fajta képei; a kártya megkapja, hány kép következik', () => {
    const a = blob('a'); const b = blob('b'); const c = blob('c')
    const cards: Record<string, Blob> = {}
    const seen: string[] = []
    const out = withGroupCards([{ field: 'oversize', blob: a }, { field: 'oversize', blob: b }, { field: 'do_not_place', blob: c }], (field, count) => {
      seen.push(`${field}:${count}`)
      return (cards[field] = blob(`kártya ${field}`))
    })
    expect(seen).toEqual(['oversize:2', 'do_not_place:1'])
    expect(out).toEqual([cards.oversize, a, b, cards.do_not_place, c])
  })
  it('ha kártya nem készíthető, a képek ugyanabban a sorrendben mennek, kártya nélkül', () => {
    const a = blob('a'); const b = blob('b')
    expect(withGroupCards([{ field: 'nf', blob: a }, { field: 'cancelled', blob: b }], () => null)).toEqual([a, b])
    expect(withGroupCards([], () => blob('x'))).toEqual([])
  })
  it('rajzolni nem tudó környezetben a kártya-készítő nullát ad', async () => {
    const { makeGroupCard } = await import('./groupCard')
    expect(makeGroupCard('Érvénytelen kód', 2, 'AB1234')).toBeNull()
  })
})
