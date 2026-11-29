import { describe, expect, it } from 'vitest'
import { chunkPairs, makeDiffSheet, partLabel, planSheet, readySheets, sheetParts } from './diffSheet'

describe('összefűzött eltérés-kép', () => {
  it('egy képre legfeljebb két fotó kerül', () => {
    expect(chunkPairs(['a', 'b', 'c', 'd', 'e'])).toEqual([['a', 'b'], ['c', 'd'], ['e']])
    expect(chunkPairs(['a'])).toEqual([['a']])
    expect(chunkPairs([])).toEqual([])
  })
  it('a fejléc megmondja, hányadik képek vannak a lapon', () => {
    expect(partLabel(1, 1, 1)).toBe('1 kép')
    expect(partLabel(1, 2, 2)).toBe('2 kép')
    expect(partLabel(1, 2, 5)).toBe('1–2. kép, összesen 5')
    expect(partLabel(5, 1, 5)).toBe('5. kép, összesen 5')
    expect(sheetParts({ field: 'nf', ids: ['a', 'b', 'c'] })).toEqual([{ ids: ['a', 'b'], part: '1–2. kép, összesen 3' }, { ids: ['c'], part: '3. kép, összesen 3' }])
  })
  it('két álló fotó egymás mellé kerül, két fekvő egymás alá; a hosszabb oldal a célméret', () => {
    const portrait = { w: 1200, h: 1600 }
    const landscape = { w: 1600, h: 1200 }
    const row = planSheet([portrait, portrait])
    expect(row.layout).toBe('row')
    expect(Math.max(row.W, row.H)).toBe(1920)
    expect(row.cells[0].y).toBe(row.head)
    expect(row.cells[1].x).toBeGreaterThan(row.cells[0].x + row.cells[0].w)
    // a két fotó egyforma magas, az arányuk megmarad
    expect(row.cells[0].h).toBe(row.cells[1].h)
    expect(Math.abs(row.cells[0].w / row.cells[0].h - 0.75)).toBeLessThan(0.01)
    const col = planSheet([landscape, landscape])
    expect(col.layout).toBe('column')
    expect(col.cells[1].y).toBeGreaterThan(col.cells[0].y + col.cells[0].h)
    expect(col.cells[0].w).toBe(col.W)
    // a fotók a kész képen nem lógnak ki
    for (const p of [row, col]) for (const c of p.cells) { expect(c.x + c.w).toBeLessThanOrEqual(p.W + 1); expect(c.y + c.h).toBeLessThanOrEqual(p.H + 1) }
  })
  it('egy fotónál a fejléc alatt a teljes szélességet kapja', () => {
    const one = planSheet([{ w: 1200, h: 1600 }])
    expect(one.layout).toBe('single')
    expect(one.cells).toHaveLength(1)
    expect(one.cells[0].w).toBe(one.W)
    expect(one.H).toBe(1920)
  })
  it('rajzolni nem tudó környezetben nincs összefűzött kép — a fotók összefűzés nélkül mennek', async () => {
    expect(await makeDiffSheet([new Blob(['x'])], { title: 'Érvénytelen kód' })).toBeNull()
    expect(readySheets('s1', { field: 'nf', ids: ['a'] }, {})).toBeNull()
  })
})
