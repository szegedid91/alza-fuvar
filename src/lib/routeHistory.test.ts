import { describe, expect, it } from 'vitest'
import { diffUploads, flowCounts, groupUploads, planKmFor, routeMatrix, uploadStart, withCarriedRoutes, type PlanVersion, type RouteMeta } from './routeHistory'

const v = (id: string, code: string, at: string, codes: string[], source = 'a.xlsx', start: string | null = '05:30:00', eta?: Record<string, string>): PlanVersion => ({
  id, route_id: null, code, source, imported_at: at, imported_by: null, planned_start: start, planned_end: null,
  stops: codes.map((c) => ({ box_id: null, code: c, name: null, eta: eta?.[c] ?? null, etd: null, deadline: null })),
})

describe('groupUploads', () => {
  it('az egy fájlból, időben közel betöltött járatok egy feltöltés', () => {
    const u = groupUploads([
      v('1', 'R', '2026-11-13T07:37:56Z', ['A']), v('2', 'G', '2026-11-13T07:37:55Z', ['B']),
      v('3', 'R', '2026-10-30T13:37:58Z', ['A'], 'b.xlsx'), v('4', 'G', '2026-10-30T13:37:57Z', ['B'], 'b.xlsx'),
    ])
    expect(u.map((x) => [x.source, x.routes.map((r) => r.code).join('')])).toEqual([['b.xlsx', 'GR'], ['a.xlsx', 'GR']])
  })
})

describe('diffUploads', () => {
  it('új, lekerült, áthelyezett, sorrend és idő', () => {
    const prev = groupUploads([v('1', 'R', '2026-10-30T13:00:00Z', ['A', 'B', 'C'], 'p', '05:30:00', { A: '06:00:00' }), v('2', 'G', '2026-10-30T13:00:01Z', ['D', 'E'], 'p')])[0]
    const cur = groupUploads([v('3', 'R', '2026-11-13T07:00:00Z', ['B', 'A', 'D', 'X'], 'c', '05:00:00', { A: '06:15:00' }), v('4', 'G', '2026-11-13T07:00:01Z', ['E'], 'c'), v('5', 'J', '2026-11-13T07:00:02Z', ['Y'], 'c')])[0]
    const d = diffUploads(prev, cur)
    const r = d.routes.find((x) => x.code === 'R')!
    expect(r.added).toEqual([{ code: 'D', from: 'G' }, { code: 'X', from: null }])
    expect(r.removed).toEqual([{ code: 'C', to: null }])
    expect(r.reordered).toBe(2)
    expect(r.etaShifts).toEqual([{ code: 'A', from: '06:00:00', to: '06:15:00', minutes: 15 }])
    expect(r.startFrom).toBe('05:30:00'); expect(r.startTo).toBe('05:00:00')
    expect(d.routes.find((x) => x.code === 'G')!.removed).toEqual([{ code: 'D', to: 'R' }])
    expect(d.routes.find((x) => x.code === 'J')!.status).toBe('new')
    expect(d.totals).toEqual({ boxes: 6, prevBoxes: 5, added: 2, removed: 1, moved: 1, reordered: 2, etaChanged: 1 })
  })
  it('első feltöltésnél minden box új, előzmény nélkül', () => {
    const cur = groupUploads([v('1', 'R', '2026-10-28T13:00:00Z', ['A', 'B'], 'első')])[0]
    const d = diffUploads(null, cur)
    expect(d.routes[0].status).toBe('new'); expect(d.totals.added).toBe(2)
  })
})

describe('planKmFor', () => {
  const plan = (dist: (number | null)[], planKm: number | null = 10): PlanVersion => ({
    id: 'p', route_id: 'r', code: 'R', source: 'a.xlsx', imported_at: '2026-11-13T07:00:00Z', imported_by: null, planned_start: null, planned_end: null,
    plan_km: planKm, back_km: 4, stops: dist.map((d, i) => ({ box_id: `b${i}`, code: `AB${i}`, name: null, eta: null, etd: null, deadline: null, dist_km: d })),
  })
  it('a táblázat km-e, ha a boxok és a sorrend egyezik', () => {
    expect(planKmFor(plan([5, 1]), ['b0', 'b1'])).toEqual({ status: 'ok', total: 10, legs: [5, 1], back: 4 })
  })
  it('kézi módosítás után nincs km (nem számolunk helyette semmit)', () => {
    expect(planKmFor(plan([5, 1]), ['b1', 'b0'])).toEqual({ status: 'changed' })
    expect(planKmFor(plan([5, 1]), ['b0'])).toEqual({ status: 'changed' })
  })
  it('ha a tervben nincs km, nincs km', () => {
    expect(planKmFor(plan([5, null]), ['b0', 'b1'])).toEqual({ status: 'none' })
    expect(planKmFor(plan([5, 1], null), ['b0', 'b1'])).toEqual({ status: 'none' })
    expect(planKmFor(null, ['b0'])).toEqual({ status: 'none' })
  })
})

describe('withCarriedRoutes — a feltöltésből kimaradt járat nem „megszűnt”', () => {
  it('ha csak a G járat változik az újrafeltöltésnél, az I és az R változatlan marad', () => {
    const versions = [
      v('1', 'G', '2026-11-10T08:00:00Z', ['a', 'b']), v('2', 'I', '2026-11-10T08:00:10Z', ['c']), v('3', 'R', '2026-11-10T08:00:20Z', ['d', 'e']),
      v('4', 'G', '2026-11-13T09:00:00Z', ['a', 'b', 'f']), // csak a G kapott új verziót
    ]
    const uploads = withCarriedRoutes(groupUploads(versions))
    expect(uploads[1].routes.map((r) => r.code)).toEqual(['G', 'I', 'R'])
    const d = diffUploads(uploads[0], uploads[1])
    expect(d.routes.map((r) => [r.code, r.status])).toEqual([['G', 'changed'], ['I', 'same'], ['R', 'same']])
    expect(d.totals.boxes).toBe(6)
    expect(d.totals.prevBoxes).toBe(5)
  })
  it('carry nélkül ugyanez „megszűnt”-nek látszana (ez volt a hiba)', () => {
    const versions = [v('1', 'G', '2026-11-10T08:00:00Z', ['a']), v('2', 'I', '2026-11-10T08:00:10Z', ['c']), v('4', 'G', '2026-11-13T09:00:00Z', ['a', 'f'])]
    const raw = groupUploads(versions)
    expect(diffUploads(raw[0], raw[1]).routes.find((r) => r.code === 'I')?.status).toBe('removed')
  })
})

describe('járat-váltás: a megszűnt járat nem él tovább, az új attól a naptól él', () => {
  const versions = [
    v('1', 'R', '2026-12-01T09:00:00Z', ['a', 'b'], 'Utod 26-12-04.xlsx'), v('2', 'G', '2026-12-01T09:00:01Z', ['c', 'd', 'e'], 'Utod 26-12-04.xlsx'),
    v('3', 'S', '2026-12-17T18:15:00Z', ['c', 'd', 'x'], 'UTOD - Po sezóne.xlsx'), v('4', 'AB', '2026-12-17T18:15:00Z', ['y'], 'UTOD - Po sezóne.xlsx'),
  ]
  const dated: RouteMeta[] = [
    { id: 'r', code: 'R', active: true, valid_to: '2027-01-04', sort_order: 1 }, { id: 'g', code: 'G', active: true, valid_to: '2027-01-04', sort_order: 2 },
    { id: 's', code: 'S', active: true, valid_from: '2027-01-05', sort_order: 5 }, { id: 'ab', code: 'AB', active: true, valid_from: '2027-01-05', sort_order: 8 },
  ]
  it('a kezdőnap a fájlnévből, ennek hiányában az új járatok első napjából jön', () => {
    const u = groupUploads(versions)
    expect([uploadStart(u[0], dated), uploadStart(u[1], dated)]).toEqual([{ day: '2026-12-04', known: true }, { day: '2027-01-05', known: true }])
    expect(uploadStart(u[1]).known).toBe(false)
  })
  it('a régi járatok megszűntek, a boxaik átkerültek', () => {
    const up = withCarriedRoutes(groupUploads(versions), dated)
    expect(up[1].routes.map((r) => r.code)).toEqual(['AB', 'S'])
    const d = diffUploads(up[0], up[1])
    expect(d.routes.map((r) => [r.code, r.status])).toEqual([['AB', 'new'], ['G', 'removed'], ['R', 'removed'], ['S', 'new']])
    expect(flowCounts(d.routes.find((r) => r.code === 'S')!.added.map((a) => a.from))).toEqual([{ route: 'G', n: 2 }, { route: null, n: 1 }])
  })
  it('kézi kivezetésnél is (dátum nélkül), de a később még frissülő járat megmarad', () => {
    const off = dated.map((m) => ({ ...m, valid_from: null, valid_to: null, active: !['R', 'G'].includes(m.code) }))
    expect(withCarriedRoutes(groupUploads(versions), off)[1].routes.map((r) => r.code)).toEqual(['AB', 'S'])
    const more = [...versions, v('5', 'G', '2026-12-20T09:00:00Z', ['c'], 'Utod 26-12-21.xlsx')]
    expect(withCarriedRoutes(groupUploads(more), off)[1].routes.map((r) => r.code)).toEqual(['AB', 'G', 'S'])
  })
  it('tábla: felül az élő járatok a megszokott sorrendben, a megszűnt egyszer jelzi a végét', () => {
    const m = routeMatrix(withCarriedRoutes(groupUploads(versions), dated), dated)
    expect(m.rows.map((r) => [r.code, r.alive, r.cells.map((c) => c?.state ?? null)])).toEqual([
      ['S', true, [null, 'new']], ['AB', true, [null, 'new']], ['R', false, ['first', 'ended']], ['G', false, ['first', 'ended']],
    ])
    expect(m.totals.map((t) => [t.routes, t.boxes, t.km])).toEqual([[2, 5, null], [2, 4, null]])
  })
})
