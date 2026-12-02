import { describe, it, expect } from 'vitest'
import { scheduleWarnings, scheduleMessage, warningLine, pickBoxCar, usualXlCars, dayNameOf, crewConflicts, type PlanShift } from './dayPlan'

const routes = [
  { id: 'R', code: 'R', active: true, is_relief: false, sort_order: 1 },
  { id: 'G', code: 'G', active: true, is_relief: false, sort_order: 2 },
  { id: 'I', code: 'I', active: true, is_relief: false, sort_order: 3 },
  { id: 'X', code: 'X', active: true, is_relief: true, sort_order: 9 },
]
const names: Record<string, string> = { a: 'Dömsödi Dávid', b: 'Koreny Mihály', c: 'Fentős Erik', m: 'Mezei Sándor', f: 'Fazekas Ákos', t: 'Tanuló Tamás' }
const o = { routes, nameOf: (id: string) => names[id] ?? id, plateOf: (id: string) => id.toUpperCase(), crewOf: (id: string): 1 | 2 => (id.startsWith('xl') ? 2 : 1) }
const D = '2026-12-02' // szerda
const box = (car_id: string, round: number, driver_id: string | null, route_id: string | null = null, trainee_id: string | null = null, work_date = D): PlanShift =>
  ({ car_id, work_date, round, driver_id, loader_id: null, trainee_id, route_id, is_box: true })
const xl = (car_id: string, driver_id: string | null, loader_id: string | null, work_date = D): PlanShift =>
  ({ car_id, work_date, round: 1, driver_id, loader_id, trainee_id: null, route_id: null, is_box: false })

describe('scheduleWarnings — mire kell ránézni a beosztásban', () => {
  it('teljes nap: nincs figyelmeztetés', () => {
    const rows = [box('b1', 1, 'a', 'R'), box('b1', 2, 'a', 'G'), box('b2', 1, 'b', 'G'), box('b2', 2, 'b', 'R'), box('b3', 1, 'c', 'I'), box('b3', 2, 'c', 'I'), xl('xl1', 'm', 'f')]
    expect(scheduleWarnings(rows, o)).toEqual([])
  })
  it('lefedetlen járat: az éjszakai az indulás estéjére, a reggeli a reggel napjára szól; a váltó-járat nem kötelező', () => {
    const w = scheduleWarnings([box('b1', 1, 'a', 'R'), box('b1', 2, 'a', 'G')], o)
    expect(w.map(warningLine)).toEqual(['kedd este: G, I járat: nincs rajta ember', 'szerda reggel: R, I járat: nincs rajta ember'])
    expect(w[0]).toMatchObject({ kind: 'uncovered', shiftDay: D, day: '2026-12-01', part: 'este' })
  })
  it('ha egy körre senki nincs beosztva, arra a körre nem szól (egykörös nap)', () => {
    const w = scheduleWarnings([box('b1', 2, 'a', 'R'), box('b2', 2, 'b', 'G'), box('b3', 2, 'c', 'I')], o)
    expect(w).toEqual([])
  })
  it('járat nélküli kör és duplán beosztott ember', () => {
    const w = scheduleWarnings([box('b1', 1, 'a', 'R'), box('b2', 1, 'a', null), box('b3', 1, 'b', 'G'), box('b4', 1, 'c', 'I')], o)
    expect(w.map((x) => x.kind).sort()).toEqual(['dup', 'no-route'])
    expect(w.find((x) => x.kind === 'dup')!.text).toBe('Dömsödi Dávid egyszerre 2 autón szerepel (B1, B2)')
    expect(warningLine(w.find((x) => x.kind === 'no-route')!)).toBe('kedd este: Dömsödi Dávid: nincs járat megadva')
  })
  it('ütközés csak az, ami időben fedi egymást: az éjszakai és a másnap reggeli kör között lehet autót váltani', () => {
    // vasárnap este az egyik autóval, hétfő reggel a másikkal → NEM ütközés
    expect(scheduleWarnings([box('b1', 1, 'a', 'R'), box('b2', 2, 'a', 'G'), box('b3', 1, 'b', 'G'), box('b3', 2, 'b', 'R'), box('b4', 1, 'c', 'I'), box('b4', 2, 'c', 'I')], o)).toEqual([])
    expect(crewConflicts([box('b1', 1, 'a', 'R'), box('b2', 2, 'a', 'G')]).size).toBe(0)
    // ugyanabban a körben két autón → ütközés (az éjszakai az indulás estéjére szól)
    const night = scheduleWarnings([box('b1', 1, 'a', 'R'), box('b2', 1, 'a', 'G')], o).find((x) => x.kind === 'dup')!
    expect(warningLine(night)).toBe('kedd este: Dömsödi Dávid egyszerre 2 autón szerepel (B1, B2)')
    // XL nappal + Box reggeli kör ugyanazon a napon → ütközés; XL + az előző esti éjszakai kör → nem
    expect([...crewConflicts([xl('xl1', 'a', 'f'), box('b1', 2, 'a', 'R')]).keys()]).toEqual([`${D}|day|a`])
    expect(crewConflicts([xl('xl1', 'a', 'f'), box('b1', 1, 'a', 'R')]).size).toBe(0)
  })
  it('XL páros hiányosan', () => {
    const w = scheduleWarnings([xl('xl1', 'm', null), xl('xl2', null, 'f'), xl('egy', 'a', null)], o)
    expect(w.map((x) => x.text)).toEqual(['XL1: hiányzik a rakodó', 'XL2: hiányzik a sofőr'])
  })
})

describe('scheduleMessage — a csoportba szánt szöveg', () => {
  it('XXL nevek autónként, Box emberenként „2kör R + G”, egy körnél a napszak', () => {
    const rows = [
      xl('xl2', 'f', null), xl('xl1', 'm', 'a'),
      box('b2', 1, 'b', 'G'), box('b2', 2, 'b', 'R'), box('b1', 1, 'a', 'R', 't'), box('b1', 2, 'a', 'G', 't'),
      box('b3', 2, 'c', 'I'),
      box('b9', 1, 'c', 'I', null, '2026-12-03'), // másik nap: nem kerül bele
    ]
    expect(scheduleMessage(D, rows, o)).toBe([
      'Sziasztok Beosztás 12.02', 'XXL', 'Mezei Sándor', 'Dömsödi Dávid', 'Fazekas Ákos',
      'BOX', 'Dömsödi Dávid 2kör R + G', 'Koreny Mihály 2kör G + R', 'Fentős Erik 1kör I (reggeli)', 'Tanuló Tamás betanulás (Dömsödi Dávid mellett)',
      'TÖBBIEK SZABADNAP',
    ].join('\n'))
  })
  it('üres napra nincs üzenet; járat nélkül csak „2kör”', () => {
    expect(scheduleMessage(D, [], o)).toBe('')
    expect(scheduleMessage(D, [box('b1', 1, 'a'), box('b1', 2, 'a')], o)).toContain('Dömsödi Dávid 2kör\n')
  })
})

describe('pickBoxCar / usualXlCars', () => {
  const recent = [box('b2', 1, 'a', 'R', null, '2026-11-28'), box('b1', 1, 'a', 'R', null, '2026-11-30'), box('b1', 1, 'b', 'G')]
  it('a legutóbbi autója, ha szabad; különben az első szabad', () => {
    expect(pickBoxCar('a', '2026-12-05', recent, ['b1', 'b2', 'b3'])).toBe('b1')
    expect(pickBoxCar('a', D, recent, ['b1', 'b2', 'b3'])).toBe('b2') // b1-en aznap más van → az első szabad
    expect(pickBoxCar('c', D, recent, ['b1', 'b2'])).toBe('b2')
    expect(pickBoxCar('c', D, recent, ['b1'])).toBeNull()
  })
  it('akinek már van sora a műszakban, az autója marad', () => {
    expect(pickBoxCar('b', D, recent, ['b1', 'b2'])).toBe('b1')
  })
  it('a szokásos XL autók az utóbbi napokból', () => {
    expect(usualXlCars(D, [xl('xl1', 'm', 'f', '2026-11-30'), xl('xl2', 'm', null, '2026-10-01'), box('b1', 1, 'a')]).sort()).toEqual(['xl1'])
  })
  it('a nap neve', () => { expect(dayNameOf('2026-12-02')).toBe('szerda') })
})
