import { describe, it, expect } from 'vitest'
import { nextShiftValues, isEmptyShift, linkedMorningEdit, routePairs } from './shiftCell'

describe('nextShiftValues — a cella módosítása a friss szerver-sor alapján (LOG-07)', () => {
  it('a szerveren közben beírt sofőr megmarad, ha a másik vezető a rakodót állítja', () => {
    const server = { driver_id: 'anna', loader_id: null, trainee_id: null, route_id: null }
    expect(nextShiftValues(server, 'loader_id', 'bela')).toEqual({ driver_id: 'anna', loader_id: 'bela', trainee_id: null, route_id: null })
  })
  it('üres érték törli a mezőt; extra felülír (pl. csere)', () => {
    const server = { driver_id: 'anna', loader_id: 'bela', trainee_id: null, route_id: 'r1' }
    expect(nextShiftValues(server, 'driver_id', '')).toEqual({ driver_id: null, loader_id: 'bela', trainee_id: null, route_id: 'r1' })
    expect(nextShiftValues(server, 'driver_id', 'bela', { loader_id: 'anna' })).toEqual({ driver_id: 'bela', loader_id: 'anna', trainee_id: null, route_id: 'r1' })
  })
  it('nincs sor → csak a beírt mező', () => {
    expect(nextShiftValues(null, 'trainee_id', 'cili')).toEqual({ driver_id: null, loader_id: null, trainee_id: 'cili', route_id: null })
  })
  it('isEmptyShift: csak személy számít, a járat nem tart meg üres sort', () => {
    expect(isEmptyShift({ driver_id: null, loader_id: null, trainee_id: null, route_id: 'r1' })).toBe(true)
    expect(isEmptyShift({ driver_id: null, loader_id: 'x', trainee_id: null, route_id: null })).toBe(false)
  })
})

describe('linkedMorningEdit — az éjszakai kör embere viszi a másnap reggelit is', () => {
  const P = (o: Partial<{ driver_id: string | null; loader_id: string | null; trainee_id: string | null; route_id: string | null }>) => ({ driver_id: null, loader_id: null, trainee_id: null, route_id: null, ...o })
  it('új éjszakai sofőr → az üres reggeli is ő', () => {
    expect(linkedMorningEdit(null, null, 'driver_id', 'a')).toEqual({ field: 'driver_id', value: 'a' })
  })
  it('az éjszakai sofőr cseréje → a vele összekötött reggeli követi; a más emberre írt reggeli nem', () => {
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'driver_id', 'b')).toEqual({ field: 'driver_id', value: 'b' })
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'x' }), 'driver_id', 'b')).toBeNull()
  })
  it('az éjszakai kiürítése az összekötött reggelit is üríti; a külön beírt reggeli marad', () => {
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'driver_id', '')).toEqual({ field: 'driver_id', value: '' })
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'x' }), 'driver_id', '')).toBeNull()
    expect(linkedMorningEdit(P({ driver_id: 'a' }), null, 'driver_id', '')).toBeNull()
  })
  it('ha már ugyanaz van a reggelin, nincs teendő', () => {
    expect(linkedMorningEdit(null, P({ driver_id: 'a' }), 'driver_id', 'a')).toBeNull()
  })
  it('betanuló: új reggeli sorra átmegy; később csak akkor követ, ha ugyanaz viszi a reggelit', () => {
    expect(linkedMorningEdit(P({ trainee_id: 't' }), null, 'driver_id', 'a')).toEqual({ field: 'driver_id', value: 'a', extra: { trainee_id: 't' } })
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'trainee_id', 't')).toEqual({ field: 'trainee_id', value: 't' })
    expect(linkedMorningEdit(P({ driver_id: 'a', trainee_id: 't' }), P({ driver_id: 'a', trainee_id: 't' }), 'trainee_id', '')).toEqual({ field: 'trainee_id', value: '' })
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'x' }), 'trainee_id', 't')).toBeNull()
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a', trainee_id: 'm' }), 'trainee_id', 't')).toBeNull()
  })
  it('járat: a szokásos pár kerül a reggelire, de a kézzel átírt reggeli járat megmarad', () => {
    const hint = (r: string) => ({ R: 'G', G: 'R', I: 'I' } as Record<string, string>)[r] ?? null
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'route_id', 'R', hint)).toEqual({ field: 'route_id', value: 'G' })
    // az éjszakai R → G csere a reggelit is átfordítja (az eddigi a régi pár volt)
    expect(linkedMorningEdit(P({ driver_id: 'a', route_id: 'R' }), P({ driver_id: 'a', route_id: 'G' }), 'route_id', 'G', hint)).toEqual({ field: 'route_id', value: 'R' })
    // kézzel átírt reggeli (nem a pár) marad
    expect(linkedMorningEdit(P({ driver_id: 'a', route_id: 'R' }), P({ driver_id: 'a', route_id: 'I' }), 'route_id', 'G', hint)).toBeNull()
    // nincs minta / más viszi a reggelit / járat törlése
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'route_id', 'J', hint)).toBeNull()
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'x' }), 'route_id', 'R', hint)).toBeNull()
    expect(linkedMorningEdit(P({ driver_id: 'a', route_id: 'R' }), P({ driver_id: 'a', route_id: 'G' }), 'route_id', '', hint)).toBeNull()
  })
  it('a rakodó mező nem követ', () => {
    expect(linkedMorningEdit(P({ driver_id: 'a' }), P({ driver_id: 'a' }), 'loader_id', 'l')).toBeNull()
  })
})

describe('routePairs — melyik éjszakai járathoz melyik reggeli szokott tartozni', () => {
  const r = (car_id: string, work_date: string, round: number, driver_id: string | null, route_id: string | null) => ({ car_id, work_date, round, driver_id, route_id, is_box: true })
  it('ugyanaz az ember, autó és műszak; a legfrissebb műszak dönt', () => {
    const pairs = routePairs([
      r('c1', '2026-11-03', 1, 'a', 'R'), r('c1', '2026-11-03', 2, 'a', 'R'),
      r('c1', '2026-11-20', 1, 'a', 'R'), r('c1', '2026-11-20', 2, 'a', 'G'),
      r('c2', '2026-11-20', 1, 'b', 'I'), r('c2', '2026-11-20', 2, 'b', 'I'),
      // más viszi a reggelit → nem minta
      r('c3', '2026-11-20', 1, 'c', 'J'), r('c3', '2026-11-20', 2, 'd', 'G'),
    ])
    expect(Object.fromEntries(pairs)).toEqual({ R: 'G', I: 'I' })
  })
})
