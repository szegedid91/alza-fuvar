import { describe, expect, it } from 'vitest'
import { groupByValidity, routeLiveBetween, routeLiveOn, routePhase, validityText } from './routeValidity'

const old = { code: 'R', active: true, valid_from: null, valid_to: '2027-01-04', sort_order: 1 }
const neu = { code: 'S', active: true, valid_from: '2027-01-05', valid_to: null, sort_order: 5 }

describe('járat érvényessége', () => {
  it('a váltás napján a régi már nem, az új már él', () => {
    expect([routeLiveOn(old, '2027-01-04'), routeLiveOn(neu, '2027-01-04')]).toEqual([true, false])
    expect([routeLiveOn(old, '2027-01-05'), routeLiveOn(neu, '2027-01-05')]).toEqual([false, true])
  })
  it('dátum nélkül mindig él, kivezetve soha', () => {
    expect(routeLiveOn({ active: true }, '2020-01-01')).toBe(true)
    expect(routeLiveOn({ active: false, valid_from: '2020-01-01' }, '2026-01-01')).toBe(false)
  })
  it('időszak: a váltás hónapjában mindkettő, előtte-utána csak az egyik', () => {
    expect([routeLiveBetween(old, '2027-01-01', '2027-01-31'), routeLiveBetween(neu, '2027-01-01', '2027-01-31')]).toEqual([true, true])
    expect([routeLiveBetween(old, '2027-02-01', '2027-02-28'), routeLiveBetween(neu, '2026-12-01', '2026-12-31')]).toEqual([false, false])
  })
  it('állapot és csoportosítás', () => {
    expect([routePhase(old, '2026-12-17'), routePhase(neu, '2026-12-17'), routePhase(old, '2027-01-05'), routePhase({ active: false }, '2027-01-05')]).toEqual(['live', 'upcoming', 'ended', 'off'])
    const g = groupByValidity([neu, { ...neu, code: 'AB', sort_order: 8 }, old], '2026-12-17')
    expect(g.map((x) => [x.phase, x.routes.map((r) => r.code).join()])).toEqual([['live', 'R'], ['upcoming', 'S,AB']])
    expect(validityText(old)).toBe('utolsó nap: 2027.01.04.')
  })
})
