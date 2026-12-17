// Napi beosztás (a vezető „Beosztás HH.NN” nézete): figyelmeztetések, a csoportba szánt üzenet szövege,
// és az autó-ajánlás. Tiszta függvények — a Napi nézet, a heti tábla, a kezdőlap és a hónapzárás is ezeket használja.
//
// EGY BEOSZTÁS-NAP (munkanap, work_date = D): az XL párosok D napján dolgoznak; a Box-műszak ÉJSZAKAI köre
// (1. kör) az ELŐZŐ este indul, a REGGELI (2. kör) D reggelén — ahogy a csoportba is kimegy: „Beosztás D”.
import { addDays } from './calendar'
import { routeLiveOn } from './routeValidity'

export interface PlanShift {
  id?: string
  car_id: string
  work_date: string
  round: number | null
  driver_id: string | null
  loader_id: string | null
  trainee_id: string | null
  route_id: string | null
  is_box: boolean | null
}
export interface PlanRoute { id: string; code: string; active: boolean; is_relief?: boolean | null; sort_order?: number | null; valid_from?: string | null; valid_to?: string | null }

const isNight = (s: PlanShift) => !!s.is_box && (s.round ?? 1) === 1
const isMorning = (s: PlanShift) => !!s.is_box && (s.round ?? 1) === 2
const people = (s: PlanShift) => [s.driver_id, s.loader_id, s.trainee_id].filter((x): x is string => !!x)
export const sortRoutes = <T extends PlanRoute>(routes: T[]): T[] =>
  [...routes].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.code.localeCompare(b.code, 'hu'))

// ---- Ütközés: ugyanaz az ember EGYSZERRE két autón ----
// Két beosztás akkor ütközik, ha időben fedik egymást:
//  - 'night': a Box éjszakai köre (előző este indul);
//  - 'day':   a Box reggeli köre ÉS az XL nappal (a reggeli kör belelóg az XL napjába).
// Az éjszakai és a másnap reggeli kör NEM ütközik egymással: a két kör között lehet autót váltani.
export type TimeBand = 'night' | 'day'
export const timeBand = (s: PlanShift): TimeBand => (isNight(s) ? 'night' : 'day')
// kulcs: `${munkanap}|${sáv}|${ember}` → az érintett autók (csak ahol egynél több van)
export function crewConflicts(shifts: PlanShift[]): Map<string, Set<string>> {
  const carsOf = new Map<string, Set<string>>()
  for (const s of shifts) for (const uid of people(s)) {
    const k = `${s.work_date}|${timeBand(s)}|${uid}`
    if (!carsOf.has(k)) carsOf.set(k, new Set())
    carsOf.get(k)!.add(s.car_id)
  }
  return new Map([...carsOf].filter(([, cs]) => cs.size > 1))
}
export const conflictKey = (workDate: string, band: TimeBand, userId: string) => `${workDate}|${band}|${userId}`

// ---- Figyelmeztetések ----
// day: a NAPTÁRI nap, amire a figyelmeztetés vonatkozik (az éjszakai körnél az indulás estéje);
// part: napszak a Box-köröknél. A szöveg napszakkal együtt, nap nélkül áll (a napot a megjelenítő írja ki).
export type WarnKind = 'dup' | 'no-route' | 'uncovered' | 'no-loader' | 'no-driver'
export interface PlanWarning { kind: WarnKind; shiftDay: string; day: string; part: '' | 'este' | 'reggel'; text: string }

export function scheduleWarnings(shifts: PlanShift[], o: {
  routes: PlanRoute[]
  nameOf: (userId: string) => string
  plateOf: (carId: string) => string
  // az autó létszáma XL napon (2 = sofőr + rakodó)
  crewOf: (carId: string) => 1 | 2
}): PlanWarning[] {
  const out: PlanWarning[] = []
  const byDay = new Map<string, PlanShift[]>()
  for (const s of shifts) { if (!byDay.has(s.work_date)) byDay.set(s.work_date, []); byDay.get(s.work_date)!.push(s) }
  const candidates = sortRoutes(o.routes.filter((r) => r.active && !r.is_relief))
  for (const [d, rows] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    const eve = addDays(d, -1)
    const required = candidates.filter((r) => routeLiveOn(r, d)) // csak az aznap érvényes járatokra kell ember
    // ugyanaz az ember EGYSZERRE több autón (az éjszakai és a másnap reggeli kör között lehet autót váltani — az nem ütközés)
    for (const [k, cs] of crewConflicts(rows)) {
      const [, band, uid] = k.split('|')
      const night = band === 'night'
      out.push({ kind: 'dup', shiftDay: d, day: night ? eve : d, part: night ? 'este' : '', text: `${o.nameOf(uid)} egyszerre ${cs.size} autón szerepel (${[...cs].map(o.plateOf).sort().join(', ')})` })
    }
    // Box-kör emberrel, de járat nélkül
    for (const s of rows) {
      if (!s.is_box || !s.driver_id || s.route_id) continue
      const night = isNight(s)
      out.push({ kind: 'no-route', shiftDay: d, day: night ? eve : d, part: night ? 'este' : 'reggel', text: `${o.nameOf(s.driver_id)}: nincs járat megadva` })
    }
    // járat, amit az adott körben senki nem visz — csak ha arra a körre már van valaki beosztva
    // (ha egy körre senki nincs, az a kör aznap nem megy, vagy még nincs megírva)
    for (const [round, part, day] of [[1, 'este', eve], [2, 'reggel', d]] as const) {
      const staffed = rows.filter((s) => s.is_box && (s.round ?? 1) === round && s.driver_id)
      if (staffed.length === 0) continue
      const taken = new Set(staffed.map((s) => s.route_id).filter(Boolean))
      const missing = required.filter((r) => !taken.has(r.id))
      if (missing.length > 0) out.push({ kind: 'uncovered', shiftDay: d, day, part, text: `${missing.map((r) => r.code).join(', ')} járat: nincs rajta ember` })
    }
    // XL páros hiányosan
    for (const s of rows) {
      if (s.is_box) continue
      if (!s.driver_id && s.loader_id) out.push({ kind: 'no-driver', shiftDay: d, day: d, part: '', text: `${o.plateOf(s.car_id)}: hiányzik a sofőr` })
      else if (s.driver_id && !s.loader_id && o.crewOf(s.car_id) === 2) out.push({ kind: 'no-loader', shiftDay: d, day: d, part: '', text: `${o.plateOf(s.car_id)}: hiányzik a rakodó` })
    }
  }
  return out
}

const DAY_SHORT = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat']
export function dayNameOf(iso: string): string { const [y, m, d] = iso.split('-').map(Number); return DAY_SHORT[new Date(y, m - 1, d).getDay()] }
// „kedd este: R járat: nincs rajta ember”
export function warningLine(w: PlanWarning): string { return `${dayNameOf(w.day)}${w.part ? ` ${w.part}` : ''}: ${w.text}` }

// ---- A csoportba szánt üzenet ----
// A megszokott forma: „Sziasztok Beosztás 12.02 / XXL / nevek… / BOX / Név 2kör R + G …”.
export function scheduleMessage(day: string, shifts: PlanShift[], o: {
  routes: PlanRoute[]
  nameOf: (userId: string) => string
  plateOf: (carId: string) => string
}): string {
  const rows = shifts.filter((s) => s.work_date === day)
  const code = (id: string | null) => o.routes.find((r) => r.id === id)?.code ?? null
  const order = new Map(sortRoutes(o.routes).map((r, i) => [r.id, i]))
  const lines: string[] = [`Sziasztok Beosztás ${day.slice(5, 7)}.${day.slice(8, 10)}`]

  const xl = rows.filter((s) => !s.is_box && people(s).length > 0).sort((a, b) => o.plateOf(a.car_id).localeCompare(o.plateOf(b.car_id)))
  if (xl.length > 0) {
    lines.push('XXL')
    for (const s of xl) {
      if (s.driver_id) lines.push(o.nameOf(s.driver_id))
      if (s.loader_id) lines.push(o.nameOf(s.loader_id))
      if (s.trainee_id) lines.push(`${o.nameOf(s.trainee_id)} betanulás`)
    }
  }

  // Box: emberenként egy sor — „2kör R + G”, vagy egy kör a napszakkal
  const box = rows.filter((s) => s.is_box)
  const byDriver = new Map<string, { night?: PlanShift; morning?: PlanShift }>()
  for (const s of box) {
    if (!s.driver_id) continue
    const e = byDriver.get(s.driver_id) ?? {}
    if (isNight(s)) e.night = s; else if (isMorning(s)) e.morning = s
    byDriver.set(s.driver_id, e)
  }
  const rank = (e: { night?: PlanShift; morning?: PlanShift }) => order.get((e.night ?? e.morning)?.route_id ?? '') ?? 999
  const drivers = [...byDriver].sort(([an, a], [bn, b]) => (a.night ? 0 : 1) - (b.night ? 0 : 1) || rank(a) - rank(b) || o.nameOf(an).localeCompare(o.nameOf(bn), 'hu'))
  const boxLines: string[] = []
  for (const [uid, e] of drivers) {
    const n = code(e.night?.route_id ?? null), m = code(e.morning?.route_id ?? null)
    if (e.night && e.morning) boxLines.push(`${o.nameOf(uid)} 2kör${n || m ? ` ${n ?? '?'} + ${m ?? '?'}` : ''}`)
    else if (e.night) boxLines.push(`${o.nameOf(uid)} 1kör${n ? ` ${n}` : ''} (éjszakai)`)
    else boxLines.push(`${o.nameOf(uid)} 1kör${m ? ` ${m}` : ''} (reggeli)`)
  }
  // betanulók: kivel mennek
  const seenTrainee = new Set<string>()
  for (const s of box) {
    if (!s.trainee_id || seenTrainee.has(s.trainee_id)) continue
    seenTrainee.add(s.trainee_id)
    boxLines.push(`${o.nameOf(s.trainee_id)} betanulás${s.driver_id ? ` (${o.nameOf(s.driver_id)} mellett)` : ''}`)
  }
  if (boxLines.length > 0) lines.push('BOX', ...boxLines)
  if (lines.length === 1) return ''
  lines.push('TÖBBIEK SZABADNAP')
  return lines.join('\n')
}

// ---- Autó-ajánlás a Box-műszakhoz ----
// Az ember legutóbbi Box-autója, ha a műszakban szabad; különben az első szabad Box-autó (rendszám szerint).
export function pickBoxCar(userId: string, day: string, recent: PlanShift[], boxCarIds: string[]): string | null {
  const busy = new Set(recent.filter((s) => s.work_date === day).map((s) => s.car_id))
  // ha már van sora a műszakban, az az autója
  const own = recent.find((s) => s.work_date === day && s.is_box && people(s).includes(userId))
  if (own) return own.car_id
  const last = recent.filter((s) => s.is_box && s.driver_id === userId && s.work_date < day && boxCarIds.includes(s.car_id))
    .sort((a, b) => b.work_date.localeCompare(a.work_date))[0]
  if (last && !busy.has(last.car_id)) return last.car_id
  return boxCarIds.find((id) => !busy.has(id)) ?? null
}

// Az XL autók, amik a napon szerepelnek, és azok, amik az utóbbi napokban XL-ben mentek (üres sorként felkínálva)
export function usualXlCars(day: string, recent: PlanShift[], days = 14): string[] {
  const from = addDays(day, -days)
  const ids = new Set<string>()
  for (const s of recent) if (!s.is_box && s.work_date >= from && s.work_date <= day && people(s).length > 0) ids.add(s.car_id)
  return [...ids]
}
