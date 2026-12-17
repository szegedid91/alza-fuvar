import { planValidFrom } from './planValidFrom'
// Járatterv-verziók összevetése: feltöltésről feltöltésre mi változott (boxok, áthelyezés, sorrend, idők).
export interface VersionStop { box_id: string | null; code: string | null; name: string | null; eta: string | null; etd: string | null; deadline: string | null; lat?: number | null; lng?: number | null; dist_km?: number | null }
export interface PlanVersion { id: string; route_id: string | null; code: string; source: string | null; imported_at: string; imported_by: string | null; planned_start: string | null; planned_end: string | null; stops: VersionStop[]; plan_km?: number | null; back_km?: number | null }

// Egy feltöltés = az ugyanazzal a forrással, egymáshoz közel (10 percen belül) betöltött járat-verziók
export interface Upload { key: string; at: string; source: string | null; by: string | null; routes: PlanVersion[] }
export function groupUploads(versions: PlanVersion[], windowMs = 10 * 60_000): Upload[] {
  const sorted = [...versions].sort((a, b) => a.imported_at.localeCompare(b.imported_at))
  const out: Upload[] = []
  for (const v of sorted) {
    const last = out[out.length - 1]
    if (last && (last.source ?? '') === (v.source ?? '') && new Date(v.imported_at).getTime() - new Date(last.at).getTime() <= windowMs && !last.routes.some((r) => r.code === v.code)) {
      last.routes.push(v)
    } else out.push({ key: v.id, at: v.imported_at, source: v.source, by: v.imported_by, routes: [v] })
  }
  return out
}

// Egy feltöltés nem mindig tartalmaz minden járatot: ha ugyanazt a fájlt töltik fel újra és csak egy járat változott
// (a többi verziója helyben frissül), vagy a fájlban csak egy járat van, a többi járat NEM szűnt meg — az előző
// állapotával él tovább. Ezért minden feltöltéshez hozzávesszük az addig ismert, de most nem érintett járatokat.
// KIVÉVE ami tényleg megszűnt: az utolsó napja a feltöltés érvénybe lépése előtt van, vagy kézzel kivezették és
// később sem kapott új tervet (járat-váltás: R, G, I, J helyett S, T, U, AB).
export interface RouteMeta { id: string; code: string; active: boolean; valid_from?: string | null; valid_to?: string | null; sort_order?: number | null }
export function withCarriedRoutes(uploads: Upload[], metas?: RouteMeta[]): Upload[] {
  const byCode = new Map((metas ?? []).map((m) => [m.code, m]))
  const state = new Map<string, PlanVersion>()
  return uploads.map((u, i) => {
    const day = effectiveDay(u, metas)
    for (const r of u.routes) state.set(r.code, r)
    if (metas) for (const code of [...state.keys()]) {
      if (u.routes.some((r) => r.code === code)) continue
      const m = byCode.get(code)
      const later = uploads.slice(i + 1).some((x) => x.routes.some((r) => r.code === code))
      if ((m?.valid_to && m.valid_to < day) || (!m?.active && !later)) state.delete(code)
    }
    return { ...u, routes: [...state.values()].sort((a, b) => a.code.localeCompare(b.code)) }
  })
}

// Melyik naptól érvényes a feltöltés: a fájl nevében álló dátum; ha nincs, az új járatainak első napja;
// ha az sincs, a feltöltés napja (known: false — a kezdőnapot még meg kell adni)
export function uploadStart(u: Upload, metas?: RouteMeta[]): { day: string; known: boolean } {
  const day = planValidFrom({ source: u.source, imported_at: u.at })
  if (/\d{2}-\d{2}-\d{2}/.test(u.source ?? '')) return { day, known: true }
  const from = u.routes.map((r) => metas?.find((m) => m.code === r.code)?.valid_from).filter((x): x is string => !!x && x >= day).sort()
  return from.length > 0 ? { day: from[0], known: true } : { day, known: false }
}
const effectiveDay = (u: Upload, metas?: RouteMeta[]) => uploadStart(u, metas).day

// Járat × feltöltés tábla: soronként egy járat, oszloponként egy feltöltés. Felül a legutóbbi tervben élők
// (a járatok megszokott sorrendjében), alul a megszűntek.
export interface MatrixCell { boxes: number; km: number | null; dBoxes: number | null; dKm: number | null; state: 'first' | 'new' | 'kept' | 'ended' }
export interface MatrixRow { code: string; alive: boolean; cells: (MatrixCell | null)[] }
export interface RouteMatrix { rows: MatrixRow[]; totals: { routes: number; boxes: number; km: number | null }[] }
export function routeMatrix(uploads: Upload[], metas?: RouteMeta[]): RouteMatrix {
  const order = new Map((metas ?? []).map((m) => [m.code, m.sort_order ?? 999]))
  const codes = [...new Set(uploads.flatMap((u) => u.routes.map((r) => r.code)))]
  const find = (i: number, code: string) => uploads[i]?.routes.find((r) => r.code === code)
  const kmOf = (v?: PlanVersion) => (v?.plan_km != null ? Number(v.plan_km) : null)
  const rows = codes.map((code): MatrixRow => ({
    code, alive: !!find(uploads.length - 1, code),
    cells: uploads.map((_, i) => {
      const c = find(i, code), p = i > 0 ? find(i - 1, code) : undefined
      if (!c) return p ? { boxes: 0, km: null, dBoxes: null, dKm: null, state: 'ended' } : null
      const km = kmOf(c), pkm = kmOf(p)
      return { boxes: c.stops.length, km, dBoxes: p ? c.stops.length - p.stops.length : null, dKm: km != null && pkm != null ? Math.round((km - pkm) * 10) / 10 : null, state: i === 0 ? 'first' : p ? 'kept' : 'new' }
    }),
  })).sort((a, b) => Number(b.alive) - Number(a.alive) || (order.get(a.code) ?? 999) - (order.get(b.code) ?? 999) || a.code.localeCompare(b.code, 'hu'))
  const totals = uploads.map((u) => {
    const kms = u.routes.map(kmOf)
    return { routes: u.routes.length, boxes: u.routes.reduce((n, r) => n + r.stops.length, 0), km: kms.length > 0 && kms.every((k) => k != null) ? kms.reduce<number>((a, k) => a + k!, 0) : null }
  })
  return { rows, totals }
}

// „15 a G járatról, 3 az I járatról, 1 új” — honnan jött / hová ment a járat boxainak listája
export function flowCounts(items: (string | null)[]): { route: string | null; n: number }[] {
  const m = new Map<string | null, number>()
  for (const x of items) m.set(x, (m.get(x) ?? 0) + 1)
  return [...m].map(([route, n]) => ({ route, n })).sort((a, b) => Number(a.route == null) - Number(b.route == null) || b.n - a.n)
}

const stopKey = (s: VersionStop) => s.code ?? s.box_id ?? '?'
// A jegyzékből időközben törölt box pillanatképében csak azonosító maradt — olvasható címke helyette
export const boxLabel = (k: string | null): string => (!k ? '?' : /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(k) ? 'törölt box' : k)
const minutes = (t: string | null): number | null => { if (!t) return null; const m = /^(\d{1,2}):(\d{2})/.exec(t); return m ? +m[1] * 60 + +m[2] : null }

export interface RouteDiff {
  code: string
  status: 'new' | 'removed' | 'changed' | 'same'
  count: number; prevCount: number
  added: { code: string; from: string | null }[]      // from: másik járatból jött
  removed: { code: string; to: string | null }[]      // to: másik járatba került
  reordered: number                                   // közös boxok, amelyek sorrendi helye változott
  etaShifts: { code: string; from: string | null; to: string | null; minutes: number }[]
  startFrom: string | null; startTo: string | null
}
export interface UploadDiff { routes: RouteDiff[]; totals: { boxes: number; prevBoxes: number; added: number; removed: number; moved: number; reordered: number; etaChanged: number } }

export function diffUploads(prev: Upload | null, cur: Upload): UploadDiff {
  const prevRoutes = new Map((prev?.routes ?? []).map((r) => [r.code, r]))
  const curRoutes = new Map(cur.routes.map((r) => [r.code, r]))
  const whereBefore = new Map<string, string>(), whereNow = new Map<string, string>()
  for (const r of prevRoutes.values()) for (const s of r.stops) whereBefore.set(stopKey(s), r.code)
  for (const r of curRoutes.values()) for (const s of r.stops) whereNow.set(stopKey(s), r.code)
  const codes = [...new Set([...prevRoutes.keys(), ...curRoutes.keys()])].sort()
  const routes: RouteDiff[] = codes.map((code) => {
    const p = prevRoutes.get(code), c = curRoutes.get(code)
    const pk = (p?.stops ?? []).map(stopKey), ck = (c?.stops ?? []).map(stopKey)
    const added = ck.filter((k) => !pk.includes(k)).map((k) => ({ code: k, from: whereBefore.get(k) ?? null }))
    const removed = pk.filter((k) => !ck.includes(k)).map((k) => ({ code: k, to: whereNow.get(k) ?? null }))
    const commonPrev = pk.filter((k) => ck.includes(k)), commonCur = ck.filter((k) => pk.includes(k))
    const reordered = commonPrev.filter((k, i) => commonCur[i] !== k).length
    const etaShifts: RouteDiff['etaShifts'] = []
    for (const s of c?.stops ?? []) {
      const ps = p?.stops.find((x) => stopKey(x) === stopKey(s))
      if (!ps) continue
      const a = minutes(ps.eta), b = minutes(s.eta)
      if (a != null && b != null && a !== b) etaShifts.push({ code: stopKey(s), from: ps.eta, to: s.eta, minutes: b - a })
    }
    const startFrom = p?.planned_start ?? null, startTo = c?.planned_start ?? null
    const status: RouteDiff['status'] = !p ? 'new' : !c ? 'removed' : (added.length || removed.length || reordered || etaShifts.length || (prev && startFrom !== startTo)) ? 'changed' : 'same'
    return { code, status, count: ck.length, prevCount: pk.length, added, removed, reordered, etaShifts, startFrom, startTo }
  })
  const moved = routes.reduce((n, r) => n + r.added.filter((a) => a.from).length, 0)
  return {
    routes,
    totals: {
      boxes: routes.reduce((n, r) => n + r.count, 0), prevBoxes: routes.reduce((n, r) => n + r.prevCount, 0),
      added: routes.reduce((n, r) => n + r.added.filter((a) => !a.from).length, 0),
      removed: routes.reduce((n, r) => n + r.removed.filter((x) => !x.to).length, 0),
      moved, reordered: routes.reduce((n, r) => n + r.reordered, 0), etaChanged: routes.reduce((n, r) => n + r.etaShifts.length, 0),
    },
  }
}

// "05:30:00" → "05:30"
export const hm = (t: string | null): string => (t ? t.slice(0, 5) : '—')

// A járat km-e a betöltött tervfájlból — csak ha a mostani boxok és sorrend egyezik a tervvel, és a terv minden
// szakaszához van km. Légvonalat sosem számolunk: ami nincs a táblázatban, azt nem mutatjuk.
export type PlanKm = { status: 'ok'; total: number; legs: number[]; back: number | null } | { status: 'changed' } | { status: 'none' }
export function planKmFor(plan: PlanVersion | null, currentBoxIds: string[]): PlanKm {
  if (!plan || plan.stops.length === 0) return { status: 'none' }
  const same = plan.stops.length === currentBoxIds.length && plan.stops.every((s, i) => s.box_id === currentBoxIds[i])
  if (!same) return { status: 'changed' }
  const legs = plan.stops.map((s) => s.dist_km)
  if (plan.plan_km == null || legs.some((k) => k == null)) return { status: 'none' }
  return { status: 'ok', total: Number(plan.plan_km), legs: legs.map((k) => Number(k)), back: plan.back_km != null ? Number(plan.back_km) : null }
}
