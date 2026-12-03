// Napi járatszám-tábla (a megbízó „Alapadat táblák” formátuma): soronként egy útvonal,
// naponként két oszlop — DPO db (éjszakai indulás, nálunk az 1. kör) és SD db
// (same day, hajnali 5:30-as indulás, nálunk a 2. kör) —, a végén összesítés.
// Alatta ugyanilyen elrendezésben a KM blokk: a járat aznap érvényes terv szerinti hossza, körönként.
import { downloadStyledXlsx, type XCell, type XSheet, type XStyle } from './styledXlsx'

export interface RoundShift {
  work_date: string
  round: number | null
  route_id: string | null
  // volt-e beosztott ember (üres sor nem járat)
  staffed: boolean
  // Box-kategóriás autó (járat nélküli Box-sor is körnek számít → „járat nélkül” sor)
  isBox: boolean
}
export interface RouteLike { id: string; code: string; active: boolean; is_relief: boolean }
export interface RoundsRow {
  label: string; dpo: (number | null)[]; sd: (number | null)[]; dpoTotal: number; sdTotal: number
  // km a körök után (üres, ahol nem ment kör vagy a járat hossza nem ismert)
  dpoKm: (number | null)[]; sdKm: (number | null)[]; dpoKmTotal: number; sdKmTotal: number
}
export interface RoundsTable { ym: string; days: string[]; rows: RoundsRow[]; dpoTotal: number; sdTotal: number; dpoKmTotal: number; sdKmTotal: number; hasKm: boolean }

// ---- A járat hossza egy adott napon: a napig érvénybe lépett utolsó terv km-e ----
// A terv érvényességének kezdete a feltöltött fájl nevében álló dátum („Utod 26-11-27.xlsx” → 2026-11-27),
// ennek hiányában a feltöltés napja. Ha a nap előtt még nem volt km-es terv, a legkorábbi ismert km számít.
export interface PlanVersionLike { route_id: string | null; source: string | null; imported_at: string; plan_km: number | string | null }
export function planValidFrom(v: { source: string | null; imported_at: string }): string {
  const m = (v.source ?? '').match(/(\d{2})-(\d{2})-(\d{2})/)
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(v.imported_at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function planKmResolver(versions: PlanVersionLike[]): (routeId: string, day: string) => number | null {
  const byRoute = new Map<string, { from: string; km: number }[]>()
  for (const v of versions) {
    if (!v.route_id || v.plan_km == null) continue
    const km = Number(v.plan_km)
    if (!Number.isFinite(km) || km <= 0) continue
    if (!byRoute.has(v.route_id)) byRoute.set(v.route_id, [])
    byRoute.get(v.route_id)!.push({ from: planValidFrom(v), km })
  }
  for (const list of byRoute.values()) list.sort((a, b) => a.from.localeCompare(b.from))
  return (routeId, day) => {
    const list = byRoute.get(routeId)
    if (!list || list.length === 0) return null
    let km = list[0].km
    for (const v of list) if (v.from <= day) km = v.km
    return km
  }
}

export const NO_ROUTE_LABEL = 'Járat nélkül'

export function daysOfMonth(ym: string): string[] {
  const [y, m] = ym.split('-').map(Number)
  const n = new Date(y, m, 0).getDate()
  return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)
}

export function buildRoundsTable(ym: string, routes: RouteLike[], shifts: RoundShift[], prefix = '', kmOf: (routeId: string, day: string) => number | null = () => null): RoundsTable {
  const days = daysOfMonth(ym)
  const dayIdx = new Map(days.map((d, i) => [d, i]))
  const counted = shifts.filter((s) => s.staffed && dayIdx.has(s.work_date) && (s.route_id || s.isBox))
  // Amelyik napon egyáltalán volt járat, ott a 0 is kiíródik; a többi nap üres marad (mint a mintában)
  const activeDays = new Set(counted.map((s) => s.work_date))
  const used = new Set(counted.map((s) => s.route_id ?? ''))
  const label = (code: string) => (prefix.trim() ? `${prefix.trim()} ${code}` : code)
  const blank = () => days.map((d) => (activeDays.has(d) ? 0 : null))

  const rowOf = new Map<string, RoundsRow>()
  const listed = routes
    .filter((r) => used.has(r.id) || (r.active && !r.is_relief))
    .sort((a, b) => a.code.localeCompare(b.code, 'hu'))
  const empty = (): (number | null)[] => days.map(() => null)
  const newRow = (text: string): RoundsRow => ({ label: text, dpo: blank(), sd: blank(), dpoTotal: 0, sdTotal: 0, dpoKm: empty(), sdKm: empty(), dpoKmTotal: 0, sdKmTotal: 0 })
  for (const r of listed) rowOf.set(r.id, newRow(label(r.code)))
  // törölt járatra mutató vagy járat nélküli (Box) beosztás: külön sor, hogy semmi ne vesszen el
  if (counted.some((s) => !s.route_id || !rowOf.has(s.route_id))) rowOf.set('', newRow(NO_ROUTE_LABEL))

  const r2 = (n: number) => Math.round(n * 1000) / 1000
  for (const s of counted) {
    const known = !!s.route_id && rowOf.has(s.route_id)
    const row = rowOf.get(known ? s.route_id! : '')!
    const i = dayIdx.get(s.work_date)!
    const km = known ? kmOf(s.route_id!, s.work_date) : null
    if ((s.round ?? 1) === 2) {
      row.sd[i] = (row.sd[i] ?? 0) + 1; row.sdTotal++
      if (km != null) { row.sdKm[i] = r2((row.sdKm[i] ?? 0) + km); row.sdKmTotal = r2(row.sdKmTotal + km) }
    } else {
      row.dpo[i] = (row.dpo[i] ?? 0) + 1; row.dpoTotal++
      if (km != null) { row.dpoKm[i] = r2((row.dpoKm[i] ?? 0) + km); row.dpoKmTotal = r2(row.dpoKmTotal + km) }
    }
  }
  const rows = [...rowOf.values()]
  const dpoKmTotal = r2(rows.reduce((x, r) => x + r.dpoKmTotal, 0)), sdKmTotal = r2(rows.reduce((x, r) => x + r.sdKmTotal, 0))
  return { ym, days, rows, dpoTotal: rows.reduce((x, r) => x + r.dpoTotal, 0), sdTotal: rows.reduce((x, r) => x + r.sdTotal, 0), dpoKmTotal, sdKmTotal, hasKm: dpoKmTotal + sdKmTotal > 0 }
}

// A tábla cellái A1-címzéssel (a minta elrendezése: B2-től indul) — az XLSX-író ebből dolgozik,
// és külön tesztelhető. Képlet: f (a gyorsítótárazott érték: v).
export type SheetCell = { v: string | number; t: 's' | 'n'; f?: string; z?: string }
export interface SheetModel { cells: Record<string, SheetCell>; merges: string[]; ref: string; cols: number[] }

function colName(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
// 'YYYY-MM-DD' → Excel dátum-sorszám
export function excelSerial(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000) + 25569
}

// A tábla két blokkja ugyanazzal az elrendezéssel: fejléc (dátumok), alcímek, útvonal-sorok, összesítő sor.
//  - 'db': darabszám a 2. sortól (a minta szerint);  - 'km': a darabszám-blokk alatt, egy üres sor után.
export type BlockKind = 'db' | 'km'
export interface BlockPos { kind: BlockKind; top: number; first: number; last: number; sumRow: number }
export function roundsBlocks(t: RoundsTable): BlockPos[] {
  const n = t.rows.length
  const db: BlockPos = { kind: 'db', top: 2, first: 4, last: 3 + n, sumRow: 4 + n }
  if (!t.hasKm || n === 0) return [db]
  const top = db.sumRow + 2
  return [db, { kind: 'km', top, first: top + 2, last: top + 1 + n, sumRow: top + 2 + n }]
}
const blockVals = (row: RoundsRow, kind: BlockKind) => (kind === 'km'
  ? { dpo: row.dpoKm, sd: row.sdKm, dpoTotal: row.dpoKmTotal, sdTotal: row.sdKmTotal }
  : { dpo: row.dpo, sd: row.sd, dpoTotal: row.dpoTotal, sdTotal: row.sdTotal })
const NUM_FMT: Record<BlockKind, string> = { db: '0', km: '0.00' }

export function roundsSheetModel(t: RoundsTable): SheetModel {
  const cells: Record<string, SheetCell> = {}
  const merges: string[] = []
  const dCol = (i: number, sd: boolean) => colName(2 + i * 2 + (sd ? 1 : 0)) // C-től, naponként 2 oszlop
  const totD = colName(2 + t.days.length * 2)
  const totS = colName(3 + t.days.length * 2)
  const blocks = roundsBlocks(t)

  for (const b of blocks) {
    const NUM = NUM_FMT[b.kind]
    const unit = b.kind === 'km' ? 'km' : 'Db'
    const head = b.top, sub = b.top + 1
    cells[`B${head}`] = { t: 's', v: b.kind === 'km' ? 'KM' : 'Db' }
    cells[`B${sub}`] = { t: 's', v: 'Útvonalak' }
    t.days.forEach((day, i) => {
      cells[`${dCol(i, false)}${head}`] = { t: 'n', v: excelSerial(day), z: 'yyyy-mm-dd' }
      merges.push(`${dCol(i, false)}${head}:${dCol(i, true)}${head}`)
      cells[`${dCol(i, false)}${sub}`] = { t: 's', v: `DPO ${unit}` }
      cells[`${dCol(i, true)}${sub}`] = { t: 's', v: `SD ${unit}` }
    })
    cells[`${totD}${head}`] = { t: 's', v: 'Összesen' }
    merges.push(`${totD}${head}:${totS}${head}`)
    cells[`${totD}${sub}`] = { t: 's', v: `DPO ${unit}` }
    cells[`${totS}${sub}`] = { t: 's', v: `SD ${unit}` }

    t.rows.forEach((row, r) => {
      const n = b.first + r
      const v = blockVals(row, b.kind)
      cells[`B${n}`] = { t: 's', v: row.label }
      t.days.forEach((_, i) => {
        if (v.dpo[i] != null) cells[`${dCol(i, false)}${n}`] = { t: 'n', v: v.dpo[i]!, z: NUM }
        if (v.sd[i] != null) cells[`${dCol(i, true)}${n}`] = { t: 'n', v: v.sd[i]!, z: NUM }
      })
      cells[`${totD}${n}`] = { t: 'n', v: v.dpoTotal, z: NUM, f: `SUM(${t.days.map((_, i) => `${dCol(i, false)}${n}`).join(',')})` }
      cells[`${totS}${n}`] = { t: 'n', v: v.sdTotal, z: NUM, f: `SUM(${t.days.map((_, i) => `${dCol(i, true)}${n}`).join(',')})` }
    })

    if (t.rows.length > 0) {
      cells[`B${b.sumRow}`] = { t: 's', v: 'Összesen' }
      const sumCell = (col: string, total: number): SheetCell => {
        const f = `IF(SUM(${col}${b.first}:${col}${b.last})=0,"",SUM(${col}${b.first}:${col}${b.last}))`
        return total === 0 ? { t: 's', v: '', f } : { t: 'n', v: Math.round(total * 1000) / 1000, z: NUM, f }
      }
      t.days.forEach((_, i) => {
        cells[`${dCol(i, false)}${b.sumRow}`] = sumCell(dCol(i, false), t.rows.reduce((x, r) => x + (blockVals(r, b.kind).dpo[i] ?? 0), 0))
        cells[`${dCol(i, true)}${b.sumRow}`] = sumCell(dCol(i, true), t.rows.reduce((x, r) => x + (blockVals(r, b.kind).sd[i] ?? 0), 0))
      })
      cells[`${totD}${b.sumRow}`] = sumCell(totD, b.kind === 'km' ? t.dpoKmTotal : t.dpoTotal)
      cells[`${totS}${b.sumRow}`] = sumCell(totS, b.kind === 'km' ? t.sdKmTotal : t.sdTotal)
    }
  }
  const lastRow = Math.max(blocks[blocks.length - 1].sumRow, 3)
  return {
    cells, merges,
    ref: `A1:${totS}${lastRow}`,
    cols: [2, 21, ...Array.from({ length: t.days.length * 2 + 2 }, () => 11)],
  }
}

// ---- Megjelenés: színes fejléc, hétvégék árnyalva, összesítők kiemelve, rögzített panelek ----
const C = {
  head: '0F766E', headWeekend: '475569', headText: 'FFFFFF',
  sub: 'CCFBF1', subWeekend: 'E2E8F0', subText: '134E4A',
  label: 'F8FAFC', weekend: 'F1F5F9', zero: '94A3B8', text: '0F172A',
  total: 'FEF3C7', sum: 'E2E8F0', muted: '64748B',
}
const isWeekend = (date: string): boolean => { const [y, m, d] = date.split('-').map(Number); const wd = new Date(y, m - 1, d).getDay(); return wd === 0 || wd === 6 }

// A minta elrendezése (roundsSheetModel) formázva: cím, fejlécek, minden cella szegéllyel,
// a 0 halványabb, a hétvégi napok árnyalva, az „Összesen” oszlop és sor kiemelve.
export function roundsStyledSheet(t: RoundsTable, title: string): XSheet {
  const m = roundsSheetModel(t)
  const cells: Record<string, XCell> = {}
  const dCol = (i: number, sd: boolean) => colName(2 + i * 2 + (sd ? 1 : 0))
  const totD = colName(2 + t.days.length * 2); const totS = colName(3 + t.days.length * 2)
  const put = (ref: string, style: XStyle) => {
    const src = m.cells[ref]
    cells[ref] = src ? { v: src.v, f: src.f, s: style } : { s: style }
  }
  const blocks = roundsBlocks(t)
  const rowHeights: Record<number, number> = { 1: 26 }

  cells.B1 = { v: title, s: { bold: true, size: 14, color: C.head } }
  for (const b of blocks) {
    const fmt = NUM_FMT[b.kind]
    const head = b.top, sub = b.top + 1
    // fejléc: dátumok (két összevont oszlop) + DPO / SD
    put(`B${head}`, { bold: true, color: C.headText, fill: C.head, border: true, h: 'left' })
    put(`B${sub}`, { bold: true, color: C.subText, fill: C.sub, border: true, h: 'left' })
    t.days.forEach((day, i) => {
      const we = isWeekend(day)
      const dateStyle: XStyle = { bold: true, size: 10, color: C.headText, fill: we ? C.headWeekend : C.head, border: true, h: 'center', numFmt: 'yyyy\\-mm\\-dd' }
      put(`${dCol(i, false)}${head}`, dateStyle); put(`${dCol(i, true)}${head}`, dateStyle)
      const subStyle: XStyle = { bold: true, size: 9, color: C.subText, fill: we ? C.subWeekend : C.sub, border: true, h: 'center' }
      put(`${dCol(i, false)}${sub}`, subStyle); put(`${dCol(i, true)}${sub}`, subStyle)
    })
    const totHead: XStyle = { bold: true, color: C.headText, fill: C.head, border: true, h: 'center' }
    put(`${totD}${head}`, totHead); put(`${totS}${head}`, totHead)
    const totSub: XStyle = { bold: true, size: 9, color: C.subText, fill: C.total, border: true, h: 'center' }
    put(`${totD}${sub}`, totSub); put(`${totS}${sub}`, totSub)

    // útvonal-sorok
    t.rows.forEach((row, r) => {
      const n = b.first + r
      const vals = blockVals(row, b.kind)
      put(`B${n}`, { bold: true, color: C.text, fill: C.label, border: true, h: 'left' })
      t.days.forEach((day, i) => {
        const fill = isWeekend(day) ? C.weekend : undefined
        for (const sd of [false, true]) {
          const v = sd ? vals.sd[i] : vals.dpo[i]
          put(`${dCol(i, sd)}${n}`, { color: v === 0 ? C.zero : C.text, bold: b.kind === 'db' && (v ?? 0) > 0, ...(b.kind === 'km' ? { size: 9 } : {}), ...(fill ? { fill } : {}), border: true, h: 'center', numFmt: fmt })
        }
      })
      const tot: XStyle = { bold: true, color: C.text, fill: C.total, border: true, h: 'center', numFmt: fmt }
      put(`${totD}${n}`, tot); put(`${totS}${n}`, tot)
    })

    // összesítő sor
    if (t.rows.length > 0) {
      put(`B${b.sumRow}`, { bold: true, color: C.text, fill: C.sum, topBorder: true, h: 'left' })
      const sum: XStyle = { bold: true, color: C.text, fill: C.sum, topBorder: true, h: 'center', numFmt: fmt, ...(b.kind === 'km' ? { size: 9 } : {}) }
      t.days.forEach((_, i) => { put(`${dCol(i, false)}${b.sumRow}`, sum); put(`${dCol(i, true)}${b.sumRow}`, sum) })
      const grand: XStyle = { ...sum, fill: 'FDE68A', size: 11 }
      put(`${totD}${b.sumRow}`, grand); put(`${totS}${b.sumRow}`, grand)
    }
    rowHeights[head] = 20; rowHeights[sub] = 18
    for (let n = b.first; n <= b.sumRow; n++) rowHeights[n] = 20
  }
  const hasKmBlock = blocks.some((b) => b.kind === 'km')
  const legendRow = Math.max(blocks[blocks.length - 1].sumRow, 3) + 2
  cells[`B${legendRow}`] = {
    v: `DPO = éjszakai indulás (1. kör), az indulás estéjének napján · SD = same day, hajnali 5:30-as indulás (2. kör) · a szürke oszlopok hétvégi napok${hasKmBlock ? ' · KM = a járat aznap érvényes terv szerinti hossza, körönként' : ''}`,
    s: { italic: true, size: 9, color: C.muted },
  }

  return {
    name: 'Alapadat táblák',
    cells, merges: m.merges,
    // a km-es oszlopoknak (pl. 155,25) több hely kell, mint a darabszámnak
    cols: [2, 20, ...Array.from({ length: t.days.length * 2 }, () => (hasKmBlock ? 8.5 : 7)), 10.5, 10.5],
    rowHeights, freeze: { cols: 2, rows: 3 }, landscape: true, hideGrid: true,
  }
}

export async function exportRoundsXlsx(t: RoundsTable, filename: string, title: string): Promise<void> {
  await downloadStyledXlsx(roundsStyledSheet(t, title), filename)
}
