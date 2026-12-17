import { routePhase, type Validity } from './routeValidity'
// A csütörtöki járatterv (Alza xlsx: „Routes” + „RouteDetails” lapok) beolvasása.
// Járatonként a boxok sorrendje, tervezett érkezés (ETA) / indulás (ETD) és a
// határidő („Korekce času” – eddig kell végezni a boxban), koordinátával.
export type PlanStop = {
  order: number; code: string; name: string; address: string | null
  lat: number | null; lng: number | null
  eta: string | null; etd: string | null; deadline: string | null
  distKm: number | null // közúti km az előző megállótól (az elsőnél a raktártól)
}
export type PlanRoute = {
  vehicle: string; code: string
  start: string | null; end: string | null; distanceKm: number | null
  backKm: number | null // közúti km az utolsó boxtól vissza a raktárba
  stops: PlanStop[]
}

// Excel időtört (0.229 = 05:30) vagy "HH:MM" szöveg → "HH:MM"
export function excelTime(v: unknown): string | null {
  if (v == null || v === '') return null
  if (typeof v === 'number' && Number.isFinite(v)) {
    const mins = Math.round((v % 1) * 1440) % 1440
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
  }
  if (v instanceof Date) return `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}`
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}

// „Budapest G” → „G” (a járat kódja az utolsó szó)
export function routeCodeOf(vehicle: string): string {
  const parts = vehicle.trim().split(/\s+/)
  return (parts[parts.length - 1] ?? vehicle).toUpperCase()
}

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (v == null ? null : String(v).trim() || null)

function findCol(header: unknown[], ...patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = header.findIndex((h) => typeof h === 'string' && p.test(h.trim()))
    if (i >= 0) return i
  }
  return -1
}

type Row = unknown[]
type DetailCols = { veh: number; ord: number; eta: number; etd: number; dl: number; code: number; name: number; addr: number; dist: number; lng: number; lat: number }
const BOX_CODE = /^AB\d{2,6}[A-Z]?$/i
const HEADER_SCAN = 10 // a fejléc nem mindig az első sor

const isDetailHeader = (r: Row) => findCol(r, /^vehicle$/i) >= 0 && findCol(r, /^eta$/i) >= 0
const isSummaryHeader = (r: Row) => findCol(r, /vozidla|vehicle id|járat/i) >= 0 && findCol(r, /za[čc][aá]tek|start|kezd/i) >= 0

export async function parseRoutePlan(file: File): Promise<PlanRoute[]> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  return planFromSheets(wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<Row>(wb.Sheets[n], { header: 1, raw: true, defval: null })))
}

// Két elrendezést ismer:
//  1) „Routes” + „RouteDetails” külön lapon, fejlécekkel (a heti fájl);
//  2) EGY lap: felül az összefoglaló fejléccel, alatta a részletek FEJLÉC NÉLKÜL, ugyanabban az oszlop-sorrendben.
export function planFromSheets(sheets: Row[][]): PlanRoute[] {
  let details: { rows: Row[]; cols: DetailCols } | null = null
  let summary: { head: Row; rows: Row[] } | null = null
  for (const rows of sheets) {
    const head = rows.slice(0, HEADER_SCAN)
    const d = head.findIndex(isDetailHeader)
    if (!details && d >= 0) { details = { rows: rows.slice(d + 1), cols: headerCols(rows[d]) }; continue }
    const m = head.findIndex(isSummaryHeader)
    if (!summary && m >= 0) summary = { head: rows[m], rows: rows.slice(m + 1) }
  }
  const headerless = !details
  if (!details) {
    for (const rows of sheets) {
      const cols = headerlessCols(rows)
      if (cols) { details = { rows: rows.filter((r) => isHeaderlessDetail(r, cols)), cols }; break }
    }
  }
  if (!details) throw new Error('Nem találom a járatok részletes sorait (jármű, érkezés, indulás, box-kód).')
  const c = details.cols
  if (c.veh < 0 || c.code < 0) throw new Error('Hiányzik a Vehicle vagy az Identifikátor Zakázky oszlop.')
  const at = (row: Row, i: number) => (i >= 0 ? row[i] : null)

  const byVehicle = new Map<string, PlanRoute>()
  for (const row of details.rows) {
    const vehicle = str(row[c.veh]); if (!vehicle) continue
    let r = byVehicle.get(vehicle)
    if (!r) { r = { vehicle, code: routeCodeOf(vehicle), start: null, end: null, distanceKm: null, backKm: null, stops: [] }; byVehicle.set(vehicle, r) }
    const code = str(row[c.code])
    if (!code) {
      // kezdő / záró sor (depó): az ETA az indulás, illetve a visszaérkezés
      const t = excelTime(at(row, c.eta))
      if (r.stops.length === 0 && !r.start) r.start = t; else { r.end = t; r.backKm = num(at(row, c.dist)) }
      continue
    }
    r.stops.push({
      order: num(at(row, c.ord)) ?? r.stops.length + 1, code: code.toUpperCase().replace(/\s+/g, ''),
      name: (str(at(row, c.name)) ?? code).replace(/^\*\s*/, ''),
      address: str(at(row, c.addr)),
      lat: num(at(row, c.lat)), lng: num(at(row, c.lng)),
      eta: excelTime(at(row, c.eta)), etd: excelTime(at(row, c.etd)), deadline: excelTime(at(row, c.dl)),
      distKm: num(at(row, c.dist)),
    })
  }
  // összefoglaló: tervezett kezdés / vége / km, ha van
  if (summary) {
    const rh = summary.head
    const cV = findCol(rh, /vozidla|vehicle|járat/i), cS = findCol(rh, /za[čc][aá]tek|start|kezd/i), cE = findCol(rh, /konec|end|v[eé]g/i), cKm = findCol(rh, /vzd[aá]lenost|distance|km/i)
    const cN = findCol(rh, /popt[aá]vka\s*1/i)
    for (const row of summary.rows) {
      const v = str(row[cV]); if (!v) { if (headerless) break; continue }
      const r = byVehicle.get(v)
      // fejléc nélküli résznél az oszlopokat mi következtetjük ki: az összefoglaló box-számával ellenőrizzük
      const n = headerless ? num(at(row, cN)) : null
      if (n != null && n !== (r?.stops.length ?? 0)) throw new Error(`${v}: az összefoglaló szerint ${n} box, a részletes sorokban ${r?.stops.length ?? 0} van — a fájl hiányos, vagy más az elrendezése.`)
      if (!r) continue
      r.start = excelTime(at(row, cS)) ?? r.start
      r.end = excelTime(at(row, cE)) ?? r.end
      r.distanceKm = num(at(row, cKm))
    }
  }
  const routes = [...byVehicle.values()].filter((r) => r.stops.length > 0)
  for (const r of routes) r.stops.sort((a, b) => a.order - b.order)
  if (routes.length === 0) throw new Error('A fájlban nincs egyetlen járat sem boxokkal.')
  assertUniqueRouteCodes(routes)
  return routes
}

function headerCols(h: Row): DetailCols {
  return {
    veh: findCol(h, /^vehicle$/i), ord: findCol(h, /po[řr]ad[ií]|order|sorrend/i), eta: findCol(h, /^eta$/i), etd: findCol(h, /^etd$/i),
    dl: findCol(h, /korekce|deadline|hat[aá]rid/i), code: findCol(h, /identifik|zak[aá]zk|box|k[oó]d/i), name: findCol(h, /zast[aá]vka|stop|meg[aá]ll/i),
    addr: findCol(h, /adres|address|c[ií]m/i), lng: findCol(h, /^x\b|d[eé]lka|lng|lon/i), lat: findCol(h, /^y\b|[šs][ií][řr]ka|lat/i),
    dist: findCol(h, /vzd[aá]lenost z|dist.*prev|el[őo]z[őo]t[őo]l/i),
  }
}

// Fejléc nélküli részletek: a box-kód oszlopa adja a helyet, a többi oszlop a heti fájl sorrendjében áll körülötte
// (jármű, sorszám, ETA, ETD, határidő, KÓD, név, cím, km az előzőtől, X = hosszúság, Y = szélesség)
function headerlessCols(rows: Row[]): DetailCols | null {
  for (const r of rows) {
    const code = r.findIndex((v) => typeof v === 'string' && BOX_CODE.test(v.trim()))
    if (code < 5) continue
    const cols: DetailCols = { veh: code - 5, ord: code - 4, eta: code - 3, etd: code - 2, dl: code - 1, code, name: code + 1, addr: code + 2, dist: code + 3, lng: code + 4, lat: code + 5 }
    const lat = num(r[cols.lat]), lng = num(r[cols.lng])
    const ok = !!str(r[cols.veh]) && !!excelTime(r[cols.eta]) && !!excelTime(r[cols.etd]) && lat != null && lat > 45 && lat < 49 && lng != null && lng > 16 && lng < 23
    if (!ok) throw new Error('A box-sorok oszlopai nem a megszokott sorrendben állnak (jármű, sorszám, érkezés, indulás, határidő, box-kód, név, cím, km, X, Y).')
    return cols
  }
  return null
}
// Részlet-sor: box-kód, vagy a járat kezdő / záró (depó) sora — az utóbbinál a kód üres, de van érkezés ÉS indulás
function isHeaderlessDetail(r: Row, c: DetailCols): boolean {
  if (!str(r[c.veh])) return false
  const code = str(r[c.code])
  return code ? BOX_CODE.test(code) : excelTime(r[c.eta]) != null && excelTime(r[c.etd]) != null
}

// A terv és a meglévő járatok viszonya: melyik MOST ÉLŐ járat maradt ki a fájlból (mentesítő, később induló és
// már lezárt járat nem számít) — ezek szűnnek meg, ha a megbízó új járatokra váltott (pl. R, G, I, J helyett S, T, U, AB).
export function routesMissingFromPlan<T extends Validity & { code: string; is_relief?: boolean | null }>(routes: T[], plan: { code: string }[], today: string): T[] {
  const codes = new Set(plan.map((p) => p.code.toUpperCase()))
  return routes.filter((r) => routePhase(r, today) === 'live' && !r.valid_to && !r.is_relief && !codes.has(r.code.toUpperCase()))
}

// Két jármű azonos járatkóddal (pl. „Budapest G” és „Pest G”) → az import a másodikkal
// csendben felülírná az elsőt (LOG-05): inkább hiba, a fájlt kell javítani
export function assertUniqueRouteCodes(routes: { vehicle: string; code: string }[]): void {
  const byCode = new Map<string, string[]>()
  for (const r of routes) byCode.set(r.code, [...(byCode.get(r.code) ?? []), r.vehicle])
  const dup = [...byCode.entries()].filter(([, v]) => v.length > 1)
  if (dup.length) throw new Error(`Azonos járatkód több járműnél: ${dup.map(([c, v]) => `${c} (${v.join(', ')})`).join('; ')} — a fájlban a jármű neve utolsó szava a járat kódja.`)
}

// "HH:MM[:SS]" → perc éjféltől; a késés-számításhoz
export function timeToMin(t: string | null | undefined): number | null {
  if (!t) return null
  const m = t.match(/^(\d{1,2}):(\d{2})/)
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null
}
export function fmtTime(t: string | null | undefined): string | null { return t ? t.slice(0, 5) : null }
// Határidő percben a késés-számításhoz; a hajnali (04:00 előtti) határidő a következő napra szól.
// (A kör nem számít: a hívó a planTime-mal már eldöntötte, van-e tervidő erre a körre.)
export function deadlineMin(t: string | null | undefined, _round = 1): number | null {
  const m = timeToMin(t)
  return m == null ? null : m < 240 ? m + 1440 : m
}
// A futás aktuális megállója: azonosító, aztán box, végül a sorszám (a sorrend napközbeni módosítása ne ugrassa el)
export function resolveRunIndex<T extends { id: string; box_id: string }>(run: { current_index: number; current_stop_id?: string | null; current_box_id?: string | null } | null | undefined, stops: T[]): number {
  if (!run) return 0
  if (run.current_stop_id) { const i = stops.findIndex((s) => s.id === run.current_stop_id); if (i >= 0) return i }
  if (run.current_box_id) { const i = stops.findIndex((s) => s.box_id === run.current_box_id); if (i >= 0) return i }
  return Math.min(run.current_index ?? 0, stops.length)
}
export function nowMin(): number { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }
// Késés percben a határidőhöz képest (pozitív = lejárt). A „most” ugyanazzal a hajnali szabállyal
// tolódik, mint a határidő (04:00 előtt +1 nap) — különben 00:00–03:59 között sosem látszana késés (LOG-02).
export function lateMinutes(deadline: string | null | undefined, round = 1, now = nowMin()): number | null {
  const dl = deadlineMin(deadline, round)
  if (dl == null) return null
  const n = now < 240 ? now + 1440 : now
  // A két idő külön eltolása a 04:00-s határ két oldalán ±1 napot tévedne (határidő 05:00, most 03:00 → +22 óra
  // „késés”). Ezért a különbséget hozzuk a ±12 órás sávba: ennél nagyobb késés / előny a járaton nem fordul elő.
  let d = (((n - dl) % 1440) + 1440) % 1440
  if (d > 720) d -= 1440
  return d
}

// Melyik körre szól a betöltött terv: a tervezett indulás dönti el — 03:00 és 14:59 közötti indulás a
// nappali (2., 5:30-as) kör, egyébként az éjszakai (1., 23:59-es). Az időket csak arra a körre
// alkalmazzuk, amelyikre a terv szól; a másik kör a tervből nem kap időt.
export function planRound(plannedStart: string | null | undefined): 1 | 2 {
  const m = timeToMin(plannedStart)
  if (m == null) return 1
  return m >= 180 && m < 900 ? 2 : 1
}
// A megálló tervezett ideje az adott körön: a terv körén maga az idő, a másik körön nincs
export function planTime(t: string | null | undefined, round: number, plannedStart: string | null | undefined): string | null {
  if (!t) return null
  return planRound(plannedStart) === (round === 2 ? 2 : 1) ? fmtTime(t) : null
}
