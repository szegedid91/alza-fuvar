import { describe, it, expect } from 'vitest'
import { workLogRows, filterWorkLog, sortWorkLog, workLogSummary, workLogExportRows, workLogDayLabel, workLogByDay, workLogByPerson, workLogCalendar, type WorkLogShift } from './workLog'

const sh = (work_date: string, car_id: string, round: number, is_box: boolean, driver_id: string | null, o: Partial<WorkLogShift> = {}): WorkLogShift =>
  ({ work_date, car_id, round, is_box, driver_id, loader_id: null, trainee_id: null, route_id: null, ...o })
const names: Record<string, string> = { a: 'Anna', b: 'Béla', c: 'Csaba', t: 'Tamás' }
const nameOf = (id: string) => names[id] ?? id

// 12.02 (szerda) műszak: Anna éjszaka (12.01 este) R + reggel G; Béla csak reggel R, Tamás betanul mellette; XL: Csaba + Béla rakodó
const shifts: WorkLogShift[] = [
  sh('2026-12-02', 'box1', 1, true, 'a', { route_id: 'R' }),
  sh('2026-12-02', 'box1', 2, true, 'a', { route_id: 'G' }),
  sh('2026-12-02', 'box2', 2, true, 'b', { route_id: 'R', trainee_id: 't' }),
  sh('2026-12-02', 'xl1', 1, false, 'c', { loader_id: 'b' }),
  sh('2026-12-01', 'xl1', 1, false, 'c'),
]

describe('workLogRows — a beosztásból emberenként egy sor, a kör naptári napján', () => {
  const rows = workLogRows(shifts, [{ user_id: 'a', work_date: '2026-12-02' }])
  it('az éjszakai kör az indulás estéjén áll, a reggeli és az XL a saját napján', () => {
    const anna = rows.filter((r) => r.userId === 'a').map((r) => [r.day, r.area, r.routeId])
    expect(anna).toEqual([['2026-12-01', 'night', 'R'], ['2026-12-02', 'morning', 'G']])
  })
  it('sofőr, rakodó és betanuló külön sor; a becsekkolás a munkanaphoz tartozik (mindkét körre szól)', () => {
    expect(rows).toHaveLength(7)
    expect(rows.filter((r) => r.userId === 'b').map((r) => [r.area, r.role])).toEqual([['morning', 'driver'], ['xl', 'loader']])
    expect(rows.find((r) => r.userId === 't')).toMatchObject({ area: 'morning', role: 'trainee', carId: 'box2', routeId: 'R' })
    expect(rows.filter((r) => r.userId === 'a').map((r) => r.checkedIn)).toEqual([true, true])
    expect(rows.find((r) => r.userId === 'c')!.checkedIn).toBe(false)
  })
})

describe('filterWorkLog / sortWorkLog / workLogSummary', () => {
  const rows = workLogRows(shifts)
  const range = { from: '2026-12-01', to: '2026-12-02' }
  it('időszak a naptári nap szerint: az előző esti éjszakai kör az előző naphoz tartozik', () => {
    expect(filterWorkLog(rows, { from: '2026-12-02', to: '2026-12-02' }).some((r) => r.area === 'night')).toBe(false)
    expect(filterWorkLog(rows, { from: '2026-12-01', to: '2026-12-01' }).map((r) => [r.userId, r.area])).toEqual([['a', 'night'], ['c', 'xl']])
  })
  it('ember, terület, járat és autó szerint', () => {
    expect(filterWorkLog(rows, { ...range, userId: 'b' })).toHaveLength(2)
    expect(filterWorkLog(rows, { ...range, area: 'xl' }).map((r) => r.userId).sort()).toEqual(['b', 'c', 'c'])
    expect(filterWorkLog(rows, { ...range, area: 'box' })).toHaveLength(4)
    expect(filterWorkLog(rows, { ...range, area: 'night' }).map((r) => r.userId)).toEqual(['a'])
    expect(filterWorkLog(rows, { ...range, area: 'morning' }).map((r) => r.userId).sort()).toEqual(['a', 'b', 't'])
    expect(filterWorkLog(rows, { ...range, routeId: 'R' }).map((r) => [r.userId, r.area])).toEqual([['a', 'night'], ['b', 'morning'], ['t', 'morning']])
    expect(filterWorkLog(rows, { ...range, carId: 'xl1', userId: 'c' })).toHaveLength(2)
  })
  it('rendezés: a legfrissebb nap elöl, napon belül reggeli kör, XL, éjszakai kör; azon belül név', () => {
    const s = sortWorkLog(rows, nameOf).map((r) => `${r.day.slice(8)} ${r.area} ${nameOf(r.userId)}`)
    expect(s).toEqual(['02 morning Anna', '02 morning Béla', '02 morning Tamás', '02 xl Béla', '02 xl Csaba', '01 xl Csaba', '01 night Anna'])
  })
  it('összesítő: fő×nap egyszer számol, a területek soronként', () => {
    expect(workLogSummary(rows)).toEqual({ rows: 7, people: 4, days: 6, xl: 3, night: 1, morning: 3 })
    expect(workLogSummary([])).toEqual({ rows: 0, people: 0, days: 0, xl: 0, night: 0, morning: 0 })
  })
})

describe('workLogExportRows — Excel', () => {
  it('időrendben, magyar feliratokkal; a becsekkolás csak múltbeli munkanapra mond igent / nemet', () => {
    const rows = workLogRows([...shifts, sh('2026-12-09', 'xl1', 1, false, 'c')], [{ user_id: 'a', work_date: '2026-12-02' }])
    const x = workLogExportRows(rows, { nameOf, plateOf: (id) => id.toUpperCase(), routeOf: (id) => id ?? '', today: '2026-12-05' })
    expect(x[0]).toEqual({ 'Dátum': '2026-12-01', 'Nap': 'kedd', 'Név': 'Csaba', 'Terület': 'XL', 'Járat': '', 'Rendszám': 'XL1', 'Szerep': 'sofőr', 'Becsekkolt': 'nem' })
    expect(x[1]).toMatchObject({ 'Dátum': '2026-12-01', 'Név': 'Anna', 'Terület': 'Box éjszakai', 'Járat': 'R', 'Becsekkolt': 'igen' })
    expect(x[x.length - 1]).toMatchObject({ 'Dátum': '2026-12-09', 'Becsekkolt': '' })
  })
  it('a nap címkéje', () => { expect(workLogDayLabel('2026-12-03')).toBe('12.03. csütörtök') })
})

describe('workLogByDay / workLogByPerson — áttekinthető nézetek', () => {
  const rows = workLogRows(shifts)
  const rank: Record<string, number> = { R: 1, G: 2 }
  const o = { nameOf, plateOf: (id: string) => id.toUpperCase(), routeRank: (id: string | null) => (id ? rank[id] ?? 99 : 999) }
  it('naponként, területenként, autónként egy sor: az egy autón dolgozók együtt állnak', () => {
    const g = workLogByDay(rows, o)
    expect(g.map((d) => d.day)).toEqual(['2026-12-02', '2026-12-01'])
    expect(g[0].areas.map((a) => a.area)).toEqual(['morning', 'xl'])
    // reggeli kör: járat-sorrendben (R, G); a betanuló a sofőrrel egy sorban
    expect(g[0].areas[0].crews.map((c) => [c.routeId, c.carId, c.members.map((m) => `${nameOf(m.userId)}:${m.role}`).join(',')])).toEqual([
      ['R', 'box2', 'Béla:driver,Tamás:trainee'], ['G', 'box1', 'Anna:driver'],
    ])
    // XL: sofőr és rakodó egy sorban
    expect(g[0].areas[1].crews).toHaveLength(1)
    expect(g[0].areas[1].crews[0].members.map((m) => `${nameOf(m.userId)}:${m.role}`)).toEqual(['Csaba:driver', 'Béla:loader'])
    // az előző nap: XL, majd az este induló éjszakai kör
    expect(g[1].areas.map((a) => [a.area, a.crews.length])).toEqual([['xl', 1], ['night', 1]])
    expect(workLogByDay(rows, o, false).map((d) => d.day)).toEqual(['2026-12-01', '2026-12-02'])
  })
  it('emberenként: napok, XL napok, éjszakai és reggeli körök; a legtöbb nap elöl', () => {
    expect(workLogByPerson(rows, nameOf)).toEqual([
      { userId: 'a', name: 'Anna', days: 2, xl: 0, night: 1, morning: 1 },
      { userId: 'c', name: 'Csaba', days: 2, xl: 2, night: 0, morning: 0 },
      { userId: 'b', name: 'Béla', days: 1, xl: 1, night: 0, morning: 1 },
      { userId: 't', name: 'Tamás', days: 1, xl: 0, night: 0, morning: 1 },
    ])
  })
})

describe('workLogCalendar — egy ember naptára', () => {
  const anna = workLogRows([
    ...shifts,
    sh('2026-12-01', 'xl1', 1, false, 'a'), // 12.01: XL nappal, este indul az éjszakai kör
  ]).filter((r) => r.userId === 'a')
  it('hónaponként hétfő-kezdésű rács; a napon belül időrendben (reggeli, XL, éjszakai)', () => {
    const cal = workLogCalendar(anna, '2026-12-01', '2026-12-31')
    expect(cal.map((m) => m.ym)).toEqual(['2026-12'])
    expect(cal[0].weeks).toHaveLength(5)
    // 2026.12.01 kedd: az első hét hétfője üres
    expect(cal[0].weeks[0][0]).toBeNull()
    expect(cal[0].weeks[0][1]).toMatchObject({ day: '2026-12-01', inRange: true })
    expect(cal[0].weeks[0][1]!.items.map((r) => r.area)).toEqual(['xl', 'night'])
    expect(cal[0].weeks[0][2]!.items.map((r) => [r.area, r.routeId])).toEqual([['morning', 'G']])
    expect(cal[0].weeks[0][3]!.items).toEqual([])
  })
  it('csak az időszakba eső hetek; az időszakon kívüli nap jelölve; hónaphatáron két rács', () => {
    const cal = workLogCalendar(anna, '2026-11-28', '2026-12-02')
    expect(cal.map((m) => [m.ym, m.weeks.length])).toEqual([['2026-11', 2], ['2026-12', 1]])
    const nov = cal[0].weeks.flat().filter((c) => c)
    expect(nov.filter((c) => c!.inRange).map((c) => c!.day)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30'])
    expect(cal[1].weeks[0].filter((c) => c?.inRange).map((c) => c!.day)).toEqual(['2026-12-01', '2026-12-02'])
    expect(workLogCalendar(anna, '2026-12-05', '2026-12-01')).toEqual([])
  })
})
