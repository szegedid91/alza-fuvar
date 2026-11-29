import { describe, expect, it } from 'vitest'
import { chunk, makeDiffSheet, planSheet, prepareDiffSheets, sheetState } from './diffSheet'
import { forgetFieldBlob, rememberFieldBlob } from './stopFieldPhotos'

describe('összefűzött eltérés-kép', () => {
  it('egy összefűzött képre legfeljebb három fotó kerül', () => {
    expect(chunk(['a', 'b', 'c', 'd', 'e'])).toEqual([['a', 'b', 'c'], ['d', 'e']])
    expect(chunk(['a'])).toEqual([['a']])
    expect(chunk([])).toEqual([])
  })
  const portrait = { w: 1200, h: 1600 }
  const landscape = { w: 1600, h: 1200 }
  const inside = (p: ReturnType<typeof planSheet>) => { for (const c of p.cells) { expect(c.x + c.w).toBeLessThanOrEqual(p.W + 1); expect(c.y + c.h).toBeLessThanOrEqual(p.H + 1) } }
  it('két álló fotó egymás mellé kerül, két fekvő egymás alá; a hosszabb oldal a célméret', () => {
    const row = planSheet([portrait, portrait])
    expect(row.rows).toEqual([2])
    expect(Math.max(row.W, row.H)).toBe(1920)
    expect(row.cells[1].x).toBeGreaterThan(row.cells[0].x + row.cells[0].w)
    expect(row.cells[0].h).toBe(row.cells[1].h)
    expect(Math.abs(row.cells[0].w / row.cells[0].h - 0.75)).toBeLessThan(0.01)
    const col = planSheet([landscape, landscape])
    expect(col.rows).toEqual([1, 1])
    expect(col.cells[1].y).toBeGreaterThan(col.cells[0].y + col.cells[0].h)
    inside(row); inside(col)
  })
  it('négy álló fotó 2×2-be kerül, három fotó két sorba; minden fotó a képen belül marad', () => {
    const four = planSheet([portrait, portrait, portrait, portrait])
    expect(four.rows).toEqual([2, 2])
    expect(four.cells).toHaveLength(4)
    const three = planSheet([portrait, portrait, landscape])
    expect(three.rows.reduce((a, b) => a + b, 0)).toBe(3)
    expect(three.rows.length).toBe(2)
    inside(four); inside(three)
  })
  it('egy fotó a teljes képet kitölti (fejléc nincs)', () => {
    const one = planSheet([portrait])
    expect(one.rows).toEqual([1])
    expect(one.cells[0]).toEqual({ x: 0, y: 0, w: one.W, h: one.H })
    expect(one.H).toBe(1920)
  })
  it('a fajta akkor küldhető, ha minden fotója megvan; egy fotó összefűzés nélkül megy', async () => {
    const a = new Blob(['a'], { type: 'image/jpeg' })
    const b = new Blob(['b'], { type: 'image/jpeg' })
    // még semmi nincs letöltve: nem küldhető
    expect(sheetState('sT', { field: 'nf', ids: ['x1'] })).toEqual({ ready: false, blobs: null })
    rememberFieldBlob('x1', 'sT', 'nf', a)
    prepareDiffSheets('sT', [{ field: 'nf', ids: ['x1'] }])
    expect(sheetState('sT', { field: 'nf', ids: ['x1'] })).toEqual({ ready: true, blobs: [a] })
    // két fotó, de az egyik még nem töltődött le: vár
    prepareDiffSheets('sT', [{ field: 'oversize', ids: ['x1', 'x2'] }])
    expect(sheetState('sT', { field: 'oversize', ids: ['x1', 'x2'] }).ready).toBe(false)
    // megjött: rajzolni nem tudó környezetben az összefűzés nem sikerül — a fajta ettől még küldhető, a fotók külön mennek
    rememberFieldBlob('x2', 'sT', 'oversize', b)
    prepareDiffSheets('sT', [{ field: 'oversize', ids: ['x1', 'x2'] }])
    await new Promise((r) => setTimeout(r, 5))
    expect(sheetState('sT', { field: 'oversize', ids: ['x1', 'x2'] })).toEqual({ ready: true, blobs: null })
    expect(await makeDiffSheet([a, b])).toBeNull()
    forgetFieldBlob('x1'); forgetFieldBlob('x2')
  })
  it('négy vagy több fotó nem fűződik össze: külön mennek (albumban), a készítés sorrendjében, ha mind megvan', () => {
    const blobs = ['a', 'b', 'c', 'd'].map((t) => new Blob([t], { type: 'image/jpeg' }))
    const g = { field: 'invalid_code', ids: ['y1', 'y2', 'y3', 'y4'] }
    blobs.slice(0, 3).forEach((b, i) => rememberFieldBlob(`y${i + 1}`, 'sA4', 'invalid_code', b))
    prepareDiffSheets('sA4', [g])
    // a negyedik még nem töltődött le: vár, nehogy kimaradjon kép
    expect(sheetState('sA4', g)).toEqual({ ready: false, blobs: null })
    rememberFieldBlob('y4', 'sA4', 'invalid_code', blobs[3])
    expect(sheetState('sA4', g)).toEqual({ ready: true, blobs })
    // három fotónál viszont összefűzés van (itt még nem készült el)
    expect(sheetState('sA4', { field: 'invalid_code', ids: ['y1', 'y2', 'y3'] }).ready).toBe(false)
    for (const id of g.ids) forgetFieldBlob(id)
  })
})
