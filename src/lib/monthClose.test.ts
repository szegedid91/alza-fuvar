import { describe, it, expect } from 'vitest'
import { monthCloseChecks } from './monthClose'
import type { PlanShift } from './dayPlan'

const box = (car_id: string, work_date: string, round: number, driver_id: string, route_id: string | null): PlanShift =>
  ({ car_id, work_date, round, driver_id, loader_id: null, trainee_id: null, route_id, is_box: true })
const base = { ym: '2026-11', today: '2026-12-02', nameOf: (id: string) => ({ a: 'Anna', b: 'Bela' } as Record<string, string>)[id] ?? id, plateOf: (id: string) => id.toUpperCase(), rows: [] }

describe('monthCloseChecks — mit nézz meg zárás előtt', () => {
  it('rendben lévő hónapra üres a lista', () => {
    expect(monthCloseChecks({ ...base, shifts: [box('c1', '2026-11-10', 1, 'a', 'R'), box('c1', '2026-11-10', 2, 'a', 'G')] })).toEqual([])
  })
  it('járat nélküli kör naptári nap szerint: a 12.01-i éjszakai kör 11.30-án este indult, tehát novemberi', () => {
    const g = monthCloseChecks({ ...base, shifts: [box('c1', '2026-12-01', 1, 'a', null), box('c1', '2026-12-01', 2, 'a', null), box('c2', '2026-11-01', 1, 'b', null)] })
    expect(g).toEqual([{ title: 'Járat nélküli kör (1)', lines: ['11.30. hétfő este — Anna: nincs járat megadva'] }])
  })
  it('duplán beosztott ember és túl sok előleg', () => {
    const g = monthCloseChecks({
      ...base, shifts: [box('c1', '2026-11-10', 2, 'a', 'R'), box('c2', '2026-11-10', 2, 'a', 'G')],
      rows: [{ name: 'Anna', base: 100000, advances: 120000, deductions: 5000 }, { name: 'Bela', base: 100000, advances: 90000, deductions: 0 }],
    })
    expect(g.map((x) => x.title)).toEqual(['Duplán beosztott ember (1)', 'Több előleg, mint amennyit megkeresett (1)'])
    expect(g[0].lines[0]).toBe('11.10. kedd — Anna egyszerre 2 autón szerepel (C1, C2)')
    expect(g[1].lines[0]).toBe('Anna — előleg 120000 Ft, megkeresett 95000 Ft (többlet 25000 Ft)')
  })
  it('a még tartó hónapra figyelmeztet', () => {
    const g = monthCloseChecks({ ...base, ym: '2026-12', shifts: [] })
    expect(g).toEqual([{ title: 'A hónap még tart', lines: ['Még 29 nap van hátra — zárás után a hátralévő napok beosztása és előlege sem rögzíthető.'] }])
  })
  it('a sorok időrendben állnak (nap, azon belül reggel, este), és kiírja, miből számol a megkeresett', () => {
    const g = monthCloseChecks({
      ...base, basisLabel: 'becsekkolás',
      shifts: [box('c1', '2026-11-15', 2, 'a', null), box('c2', '2026-11-15', 1, 'b', null), box('c2', '2026-11-15', 2, 'b', null), box('c1', '2026-11-15', 1, 'a', null)],
      rows: [{ name: 'Anna', base: 0, advances: 50000, deductions: 0 }],
    })
    expect(g[0].lines).toEqual([
      '11.14. szombat este — Anna: nincs járat megadva', '11.14. szombat este — Bela: nincs járat megadva',
      '11.15. vasárnap reggel — Anna: nincs járat megadva', '11.15. vasárnap reggel — Bela: nincs járat megadva',
    ])
    expect(g[1].title).toBe('Több előleg, mint amennyit megkeresett (1) — becsekkolás szerint számolva')
  })
})
