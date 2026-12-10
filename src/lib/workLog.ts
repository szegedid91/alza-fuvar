// „Ki mikor hol dolgozott”: a beosztás soraiból egy szűrhető lista — soronként egy ember egy köre / napja.
// A nap a kör NAPTÁRI napja (ahogy az elszámolás is számol): a Box éjszakai köre az indulás estéjén áll,
// a reggeli kör és az XL a saját napján. Terület: XL, Box éjszakai kör, Box reggeli kör.
import { addDays, monthGrid, shiftMonth } from './calendar'
import { dayNameOf } from './dayPlan'

export type WorkArea = 'xl' | 'night' | 'morning'
export type WorkRole = 'driver' | 'loader' | 'trainee'
// szűrő: '' = minden, 'box' = mindkét Box-kör
export type AreaFilter = '' | 'xl' | 'box' | 'night' | 'morning'

export interface WorkLogShift {
  work_date: string
  car_id: string
  round: number | null
  is_box: boolean
  driver_id: string | null
  loader_id: string | null
  trainee_id: string | null
  route_id: string | null
}
export interface WorkLogRow {
  day: string        // naptári nap
  shiftDay: string   // a beosztás munkanapja (work_date) — a becsekkolás ehhez tartozik
  userId: string
  area: WorkArea
  role: WorkRole
  carId: string
  routeId: string | null
  checkedIn: boolean
}
export interface WorkLogFilter { from: string; to: string; userId?: string; area?: AreaFilter; routeId?: string; carId?: string }

export const AREA_LABEL: Record<WorkArea, string> = { xl: 'XL', night: 'Box éjszakai', morning: 'Box reggeli' }
export const ROLE_LABEL: Record<WorkRole, string> = { driver: 'sofőr', loader: 'rakodó', trainee: 'betanuló' }
// napon belül időrendben: reggeli kör (5:30), XL (nappal), éjszakai kör (este indul)
const AREA_ORDER: Record<WorkArea, number> = { morning: 0, xl: 1, night: 2 }
const ROLE_ORDER: Record<WorkRole, number> = { driver: 0, loader: 1, trainee: 2 }

export function areaOf(s: { is_box: boolean; round: number | null }): WorkArea {
  if (!s.is_box) return 'xl'
  return (s.round ?? 1) === 1 ? 'night' : 'morning'
}

// A beosztás sorai → emberenként egy sor (sofőr, rakodó, betanuló külön)
export function workLogRows(shifts: WorkLogShift[], checkins: { user_id: string; work_date: string }[] = []): WorkLogRow[] {
  const checked = new Set(checkins.map((c) => `${c.user_id}|${c.work_date}`))
  const out: WorkLogRow[] = []
  for (const s of shifts) {
    const area = areaOf(s)
    const day = area === 'night' ? addDays(s.work_date, -1) : s.work_date
    for (const [uid, role] of [[s.driver_id, 'driver'], [s.loader_id, 'loader'], [s.trainee_id, 'trainee']] as const) {
      if (!uid) continue
      out.push({ day, shiftDay: s.work_date, userId: uid, area, role, carId: s.car_id, routeId: s.route_id, checkedIn: checked.has(`${uid}|${s.work_date}`) })
    }
  }
  return out
}

export function filterWorkLog(rows: WorkLogRow[], f: WorkLogFilter): WorkLogRow[] {
  return rows.filter((r) =>
    r.day >= f.from && r.day <= f.to
    && (!f.userId || r.userId === f.userId)
    && (!f.area || (f.area === 'box' ? r.area !== 'xl' : r.area === f.area))
    && (!f.routeId || r.routeId === f.routeId)
    && (!f.carId || r.carId === f.carId))
}

// Rendezés: nap szerint (alapból a legfrissebb elöl), napon belül időrendben, azon belül név, majd szerep
export function sortWorkLog(rows: WorkLogRow[], nameOf: (userId: string) => string, newestFirst = true): WorkLogRow[] {
  return [...rows].sort((a, b) =>
    (newestFirst ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day))
    || AREA_ORDER[a.area] - AREA_ORDER[b.area]
    || nameOf(a.userId).localeCompare(nameOf(b.userId), 'hu')
    || ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
}

export interface WorkLogSummary { rows: number; people: number; days: number; xl: number; night: number; morning: number }
// days = fő×nap (egy ember egy naptári napja egyszer számít, akárhány köre volt aznap); xl / night / morning = sorok
export function workLogSummary(rows: WorkLogRow[]): WorkLogSummary {
  const people = new Set<string>(), days = new Set<string>()
  const n: Record<WorkArea, number> = { xl: 0, night: 0, morning: 0 }
  for (const r of rows) { people.add(r.userId); days.add(`${r.userId}|${r.day}`); n[r.area]++ }
  return { rows: rows.length, people: people.size, days: days.size, ...n }
}

// '2026-12-03' → '12.03. csütörtök'
export function workLogDayLabel(day: string): string { return `${day.slice(5, 7)}.${day.slice(8, 10)}. ${dayNameOf(day)}` }

// Excel-sorok: időrendben (a legrégebbi elöl)
export function workLogExportRows(rows: WorkLogRow[], o: {
  nameOf: (userId: string) => string
  plateOf: (carId: string) => string
  routeOf: (routeId: string | null) => string
  // a becsekkolás oszlopa csak múltbeli munkanapra mond igent / nemet
  today: string
}): Record<string, unknown>[] {
  return sortWorkLog(rows, o.nameOf, false).map((r) => ({
    'Dátum': r.day,
    'Nap': dayNameOf(r.day),
    'Név': o.nameOf(r.userId),
    'Terület': AREA_LABEL[r.area],
    'Járat': o.routeOf(r.routeId),
    'Rendszám': o.plateOf(r.carId),
    'Szerep': ROLE_LABEL[r.role],
    'Becsekkolt': r.shiftDay > o.today ? '' : r.checkedIn ? 'igen' : 'nem',
  }))
}

// ---- Áttekinthető nézetek ----
// Naponként: a nap területenként (reggeli kör, XL, éjszakai kör), azon belül AUTÓNKÉNT egy sor — az egy autón
// dolgozók (sofőr, rakodó, betanuló) együtt állnak, nem külön sorokban.
export interface WorkCrewMember { userId: string; role: WorkRole; checkedIn: boolean; shiftDay: string }
export interface WorkCrew { carId: string; routeId: string | null; members: WorkCrewMember[] }
export interface WorkDayGroup { day: string; areas: { area: WorkArea; crews: WorkCrew[] }[] }

export function workLogByDay(rows: WorkLogRow[], o: {
  nameOf: (userId: string) => string
  plateOf: (carId: string) => string
  // a járatok sorrendje (R, G, I, J…); járat nélkül a végére
  routeRank: (routeId: string | null) => number
}, newestFirst = true): WorkDayGroup[] {
  const days = new Map<string, Map<WorkArea, Map<string, WorkCrew>>>()
  for (const r of rows) {
    if (!days.has(r.day)) days.set(r.day, new Map())
    const areas = days.get(r.day)!
    if (!areas.has(r.area)) areas.set(r.area, new Map())
    const crews = areas.get(r.area)!
    const k = `${r.carId}|${r.routeId ?? ''}`
    if (!crews.has(k)) crews.set(k, { carId: r.carId, routeId: r.routeId, members: [] })
    crews.get(k)!.members.push({ userId: r.userId, role: r.role, checkedIn: r.checkedIn, shiftDay: r.shiftDay })
  }
  return [...days]
    .sort(([a], [b]) => (newestFirst ? b.localeCompare(a) : a.localeCompare(b)))
    .map(([day, areas]) => ({
      day,
      areas: [...areas]
        .sort(([a], [b]) => AREA_ORDER[a] - AREA_ORDER[b])
        .map(([area, crews]) => ({
          area,
          crews: [...crews.values()]
            .map((c) => ({ ...c, members: [...c.members].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || o.nameOf(a.userId).localeCompare(o.nameOf(b.userId), 'hu')) }))
            .sort((a, b) => o.routeRank(a.routeId) - o.routeRank(b.routeId) || o.plateOf(a.carId).localeCompare(o.plateOf(b.carId))),
        })),
    }))
}

// Emberenként: hány napot dolgozott, ebből hány XL nap, hány éjszakai és hány reggeli kör
export interface WorkPersonTotal { userId: string; name: string; days: number; xl: number; night: number; morning: number }
export function workLogByPerson(rows: WorkLogRow[], nameOf: (userId: string) => string): WorkPersonTotal[] {
  const by = new Map<string, { days: Set<string>; xl: Set<string>; night: number; morning: number }>()
  for (const r of rows) {
    if (!by.has(r.userId)) by.set(r.userId, { days: new Set(), xl: new Set(), night: 0, morning: 0 })
    const p = by.get(r.userId)!
    p.days.add(r.day)
    if (r.area === 'xl') p.xl.add(r.day)
    else p[r.area]++
  }
  return [...by]
    .map(([userId, p]) => ({ userId, name: nameOf(userId), days: p.days.size, xl: p.xl.size, night: p.night, morning: p.morning }))
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'hu'))
}

// Egy ember naptára: hónaponként egy rács (hétfő-kezdéssel), naponként az aznapi sorai időrendben.
// Csak azok a hetek szerepelnek, amikbe az időszak belelóg; az időszakon kívüli napok inRange = false.
export interface WorkCalCell { day: string; inRange: boolean; items: WorkLogRow[] }
export interface WorkCalMonth { ym: string; weeks: (WorkCalCell | null)[][] }
export function workLogCalendar(rows: WorkLogRow[], from: string, to: string): WorkCalMonth[] {
  const byDay = new Map<string, WorkLogRow[]>()
  for (const r of rows) { if (!byDay.has(r.day)) byDay.set(r.day, []); byDay.get(r.day)!.push(r) }
  const out: WorkCalMonth[] = []
  if (!from || !to || from > to) return out
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = shiftMonth(ym, 1)) {
    const cells = monthGrid(ym).map((day): WorkCalCell | null => (day ? {
      day, inRange: day >= from && day <= to,
      items: [...(byDay.get(day) ?? [])].sort((a, b) => AREA_ORDER[a.area] - AREA_ORDER[b.area] || ROLE_ORDER[a.role] - ROLE_ORDER[b.role]),
    } : null))
    const weeks: (WorkCalCell | null)[][] = []
    for (let i = 0; i < cells.length; i += 7) {
      const w = cells.slice(i, i + 7)
      if (w.some((c) => c?.inRange)) weeks.push(w)
    }
    out.push({ ym, weeks })
  }
  return out
}
