import { describe, it, expect } from 'vitest'
import { deadlineMin, lateMinutes, timeToMin, assertUniqueRouteCodes, planTime, planRound, planFromSheets, routesMissingFromPlan } from './routePlan'

describe('lateMinutes — késés a határidőhöz képest (LOG-02)', () => {
  it('nappal: most − határidő', () => {
    expect(lateMinutes('10:00', 1, timeToMin('10:30')!)).toBe(30)
    expect(lateMinutes('10:00', 1, timeToMin('09:45')!)).toBe(-15)
  })
  it('hajnali határidő (04:00 előtt) a következő napra szól, és a hajnali „most” is', () => {
    expect(deadlineMin('01:30')).toBe(90 + 1440)
    // 23:50-kor az 01:30-as határidő még 100 perc múlva jár le
    expect(lateMinutes('01:30', 1, timeToMin('23:50')!)).toBe(-100)
    // 02:00-kor az 01:30-as határidő 30 perce lejárt — korábban nagy negatív szám jött ki
    expect(lateMinutes('01:30', 1, timeToMin('02:00')!)).toBe(30)
    // 00:10-kor egy 22:00-s határidő 130 perce lejárt
    expect(lateMinutes('22:00', 1, timeToMin('00:10')!)).toBe(130)
  })
  it('a 04:00-s határ két oldalán sem téved egy napot', () => {
    // határidő 05:00, most 03:00: még 2 óra van (korábban +1320 perc „késés” jött ki)
    expect(lateMinutes('05:00', 1, timeToMin('03:00')!)).toBe(-120)
    // határidő 03:30, most 04:30: 1 óra késés (korábban −1380 perc, a késés nem látszott)
    expect(lateMinutes('03:30', 1, timeToMin('04:30')!)).toBe(60)
    expect(lateMinutes('04:15', 1, timeToMin('03:40')!)).toBe(-35)
  })
  it('hiányzó határidő → null', () => {
    expect(lateMinutes(null, 1, 700)).toBeNull()
  })
})

describe('assertUniqueRouteCodes — duplikált járatkód a tervfájlban (LOG-05)', () => {
  it('két jármű azonos kóddal → hiba a nevekkel', () => {
    expect(() => assertUniqueRouteCodes([{ vehicle: 'Budapest G', code: 'G' }, { vehicle: 'Pest G', code: 'G' }, { vehicle: 'Buda H', code: 'H' }]))
      .toThrow(/G \(Budapest G, Pest G\)/)
  })
  it('egyedi kódok → nincs hiba', () => {
    expect(() => assertUniqueRouteCodes([{ vehicle: 'A 1', code: '1' }, { vehicle: 'B 2', code: '2' }])).not.toThrow()
  })
})

describe('planRound / planTime — a terv idői arra a körre szólnak, amelyiknek az indulása a tervben van', () => {
  it('5:30-as tervezett indulás → nappali (2.) kör; 23:59 vagy ismeretlen → éjszakai (1.)', () => {
    expect(planRound('05:30:00')).toBe(2)
    expect(planRound('23:59')).toBe(1)
    expect(planRound('00:30')).toBe(1)
    expect(planRound(null)).toBe(1)
  })
  it('a terv körén az idő változatlan, a másik körön nincs idő', () => {
    expect(planTime('06:19:00', 2, '05:30:00')).toBe('06:19')
    expect(planTime('06:19:00', 1, '05:30:00')).toBeNull()
    expect(planTime('01:30', 1, '23:59')).toBe('01:30')
    expect(planTime('01:30', 2, '23:59')).toBeNull()
    expect(planTime(null, 2, '05:30')).toBeNull()
  })
  it('a 2. kör késése a terv határidejéhez képest', () => {
    expect(lateMinutes(planTime('11:00', 2, '05:30'), 1, timeToMin('11:20')!)).toBe(20)
    expect(lateMinutes(planTime('11:00', 1, '05:30'), 1, timeToMin('11:20')!)).toBeNull()
  })
})

describe('planFromSheets — a megbízó járatterv-fájljának két elrendezése', () => {
  const sumHead = ['Identifikátor vozidla', 'Dopravce', 'Náklad Poptávka1', 'Startovní místo', 'Náklad Poptávka2', 'Začátek', 'Konec', 'Celková vzdálenost', 'Čas práce', 'DR/LH', 'Poznámka']
  const T = (h: number, m: number) => (h * 60 + m) / 1440
  const rows = [
    ['Budapest AB', null, T(5, 30), T(5, 30), null, null, 'Budapest AB - 1', 'Depo HULC1', 0, 19.03, 47.38],
    ['Budapest AB', 1, T(5, 50), T(5, 55), T(10, 0), 'AB9577', 'AlzaBox Barázda', 'Barázda utca 42', 12.3, 19.04, 47.46],
    ['Budapest AB', 2, T(5, 58), T(6, 3), T(10, 0), 'AB180', 'AlzaBox Bikás park', 'Bikás park', 0.63, 19.03, 47.46],
    ['Budapest AB', null, T(9, 0), T(9, 0), null, null, 'Budapest AB konec', null, 10.99, 19.03, 47.38],
  ]
  const summary = (n: number) => [sumHead, ['Budapest AB', 'Utod', n, 'Depo HULC1', 509, T(5, 30), T(9, 0), 41.87, T(3, 31), 'DR', null]]
  const expected = {
    vehicle: 'Budapest AB', code: 'AB', start: '05:30', end: '09:00', distanceKm: 41.87, backKm: 10.99,
    stops: [
      { order: 1, code: 'AB9577', name: 'AlzaBox Barázda', address: 'Barázda utca 42', lat: 47.46, lng: 19.04, eta: '05:50', etd: '05:55', deadline: '10:00', distKm: 12.3 },
      { order: 2, code: 'AB180', name: 'AlzaBox Bikás park', address: 'Bikás park', lat: 47.46, lng: 19.03, eta: '05:58', etd: '06:03', deadline: '10:00', distKm: 0.63 },
    ],
  }
  it('külön lapok, fejléccel', () => {
    const head = ['Vehicle', 'Pořadí', 'ETA', 'ETD', 'Korekce času', 'Identifikátor Zakázky', 'Zastávka', 'Adresa', 'Vzdálenost z předchozí', 'X', 'Y']
    expect(planFromSheets([summary(2), [head, ...rows]])).toEqual([expected])
  })
  it('egy lap: üres első sor, összefoglaló, alatta a részletek fejléc nélkül', () => {
    const blank = Array(11).fill(null)
    expect(planFromSheets([[blank, ...summary(2), blank, blank, ...rows]])).toEqual([expected])
  })
  it('fejléc nélkül eltérő box-szám vagy más oszlop-sorrend → hiba, nem csendes félreolvasás', () => {
    expect(() => planFromSheets([[...summary(3), ...rows]])).toThrow(/3 box.*2 van/)
    const swapped = rows.map((r) => [...r.slice(0, 9), r[10], r[9]])
    expect(() => planFromSheets([[...summary(2), ...swapped]])).toThrow(/sorrendben/)
    expect(() => planFromSheets([[['valami', 'más']]])).toThrow(/Nem találom/)
  })
})

describe('routesMissingFromPlan — a tervből kimaradt járatok', () => {
  it('csak a most élő, le nem zárt, nem mentesítő járat számít kimaradtnak', () => {
    const r = (code: string, active = true, is_relief = false, valid_from: string | null = null, valid_to: string | null = null) => ({ code, active, is_relief, valid_from, valid_to })
    const routes = [r('R'), r('G'), r('s'), r('I', false), r('M1', true, true), r('X', true, false, '2027-01-05'), r('Y', true, false, null, '2027-01-04')]
    expect(routesMissingFromPlan(routes, [{ code: 'S' }, { code: 'AB' }], '2026-12-17').map((x) => x.code)).toEqual(['R', 'G'])
  })
})
