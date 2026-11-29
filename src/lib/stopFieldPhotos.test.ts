import { describe, expect, it } from 'vitest'
import { PICK_ORDER, counterAfterPhoto, countFieldPhotos, diffCaption, diffSummary, fieldBlob, fieldPhotoList, fieldShareOrder, fieldShort, forgetFieldBlob, groupFieldPhotos, localFieldShots, markDiffSent, pendingDiffGroups, rememberFieldBlob, resetDiffSent, sentDiffIds, subscribeFieldShots } from './stopFieldPhotos'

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

describe('eltérés-fotók küldése a csoportba — fajtánként külön üzenet', () => {
  it('a sorrend a számlálóké, fajtánként csoportosítva; a mentett és a helyben lévő kép nem duplázódik', () => {
    const g = groupFieldPhotos([row('1', 's1', 'do_not_place'), row('2', 's1', 'oversize'), row('3', 's1', 'do_not_place')])
    const order = fieldShareOrder(g.s1, [{ id: '3', field: 'do_not_place' }, { id: '9', field: 'oversize' }])
    expect(order).toEqual([{ id: '2', field: 'oversize' }, { id: '9', field: 'oversize' }, { id: '1', field: 'do_not_place' }, { id: '3', field: 'do_not_place' }])
    expect(pendingDiffGroups(order, [])).toEqual([{ field: 'oversize', ids: ['2', '9'] }, { field: 'do_not_place', ids: ['1', '3'] }])
    // ami már kiment, nem kerül sorra újra; az utólag készült kép viszont igen
    expect(pendingDiffGroups(order, ['2', '9', '1'])).toEqual([{ field: 'do_not_place', ids: ['3'] }])
    expect(pendingDiffGroups(order, ['2', '9', '1', '3'])).toEqual([])
    expect(fieldShareOrder(undefined, [])).toEqual([])
  })
  it('a fajta üzenetének szövegében elöl a box neve áll, utána a fajta és a darabszám', () => {
    expect(diffCaption({ boxName: 'Budapest III - Békásmegyer', boxCode: 'AB090', field: 'invalid_code', counter: 2 })).toBe('Budapest III - Békásmegyer (AB090) – Érvénytelen kód: 2 db')
    // ha a számláló üres maradt, a darabszám elmarad; név nélkül a kód áll elöl
    expect(diffCaption({ boxName: null, boxCode: 'AB090', field: 'do_not_place', counter: 0 })).toBe('AB090 – Ne helyezd be')
    expect(diffCaption({ field: 'nf', counter: 1 })).toBe('Nem fért be (nincs szabad fiók): 1 db')
  })
  it('a most készült kép megmarad a memóriában a küldéshez, törléskor kikerül, és a változásról értesít', () => {
    let n = 0
    const off = subscribeFieldShots(() => { n++ })
    const b = new Blob(['x'], { type: 'image/jpeg' })
    rememberFieldBlob('k1', 'sA', 'nf', b)
    rememberFieldBlob('k2', 'sB', 'nf', b)
    expect(fieldBlob('k1')).toBe(b)
    expect(localFieldShots('sA')).toEqual([{ id: 'k1', field: 'nf' }])
    forgetFieldBlob('k1')
    expect(fieldBlob('k1')).toBeNull()
    expect(localFieldShots('sA')).toEqual([])
    forgetFieldBlob('k2')
    expect(n).toBe(4)
    off()
  })
  it('az elküldött képek megjegyződnek megállónként', () => {
    expect(sentDiffIds('sQ')).toEqual([])
    markDiffSent('sQ', ['a', 'b'])
    markDiffSent('sQ', ['b', 'c'])
    expect(sentDiffIds('sQ')).toEqual(['a', 'b', 'c'])
    expect(sentDiffIds('sMasik')).toEqual([])
    // „még nem volt elküldve”: a megálló képei újra sorra kerülnek
    resetDiffSent('sQ')
    expect(sentDiffIds('sQ')).toEqual([])
    expect(pendingDiffGroups([{ id: 'a', field: 'nf' }], sentDiffIds('sQ'))).toEqual([{ field: 'nf', ids: ['a'] }])
  })
})

describe('előbb a fotó, utána a fajta', () => {
  it('a választóban minden eltérés-fajta pontosan egyszer szerepel, elöl a leggyakoribbak', () => {
    expect([...PICK_ORDER].sort()).toEqual(['cancelled', 'do_not_place', 'invalid_code', 'left_on_car', 'missorted', 'nf', 'oversize', 'returned', 'shortage'])
    expect(PICK_ORDER.slice(0, 3)).toEqual(['invalid_code', 'do_not_place', 'nf'])
    expect(PICK_ORDER).not.toContain('placed')
  })
  it('a számláló legalább annyi lesz, ahány fotó van a fajtából — a már beírt nagyobb szám megmarad', () => {
    expect(counterAfterPhoto(0, 1)).toBe(1)
    expect(counterAfterPhoto(1, 2)).toBe(2)
    expect(counterAfterPhoto(5, 2)).toBe(5)
    expect(counterAfterPhoto(Number.NaN, 3)).toBe(3)
  })
})

describe('az eltérések egy sorban', () => {
  it('a becsukott gombon látszik, mit rögzített a futár — kinyitás és görgetés nélkül', () => {
    expect(diffSummary({ placed: 51, invalid_code: 2, do_not_place: 1 }, 3)).toBe('ÉK 2 · NHB 1 · 3 kép')
    expect(diffSummary({ placed: 51, shortage: 1 }, 0, 2)).toBe('Hiány 1 · 2 csomag-eltérés')
    // a behelyezett darabszám nem eltérés; ha nincs semmi, a sor üres
    expect(diffSummary({ placed: 51 }, 0)).toBe('')
  })
})
