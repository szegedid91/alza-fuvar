import { STOP_FIELDS, type StopNumKey } from './boxSheet'

// Box-lap: az eltérés-számlálók (túlméretes, érvénytelen kód, NF…) mellé csatolt fotók.
// Nem csomagonkénti tétel — egy képen több csomag is lehet, ami mind ugyanaz az eltérés.
export type DiffFieldKey = Exclude<StopNumKey, 'placed'>
export interface FieldPhoto { id: string; stop_id: string; field: string; storage_path: string | null; created_at?: string }
export type FieldPhotosByStop = Record<string, Record<string, FieldPhoto[]>>

// megállónként, azon belül eltérés-fajtánként
export function groupFieldPhotos(rows: FieldPhoto[]): FieldPhotosByStop {
  const m: FieldPhotosByStop = {}
  for (const r of rows) ((m[r.stop_id] ??= {})[r.field] ??= []).push(r)
  return m
}

// az eltérés-fajta rövid neve a képaláíráshoz („Túlméretes”, „ÉK”…)
export const fieldShort = (field: string): string => STOP_FIELDS.find((f) => f.key === field)?.short ?? field

// egy megálló fotóinak száma (a még fel nem töltött, sorban álló képek nélkül)
export function countFieldPhotos(byField: Record<string, FieldPhoto[]> | undefined): number {
  return Object.values(byField ?? {}).reduce((s, list) => s + list.length, 0)
}

// megjelenítéshez: a számlálók sorrendjében, csak a feltöltött képek
export function fieldPhotoList(byField: Record<string, FieldPhoto[]> | undefined): { field: string; short: string; path: string; id: string }[] {
  if (!byField) return []
  const order = STOP_FIELDS.map((f) => f.key as string)
  return Object.keys(byField)
    .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .flatMap((field) => byField[field].filter((p) => !!p.storage_path).map((p) => ({ field, short: fieldShort(field), path: p.storage_path!, id: p.id })))
}

// ---- Küldés a csoportba: az eltérés-fotók a kijelzőfotók UTÁN mennek, fajtánként egymás mellett ----

// A most készült képek a memóriában (a megosztást a böngéző csak koppintásra engedi, letöltésre várni akkor már nem lehet;
// a sorban álló, még fel nem töltött kép pedig máshonnan nem is érhető el). A legrégebbiek kiesnek, hogy ne nőjön a végtelenbe.
const MAX_REMEMBERED = 60
const blobs = new Map<string, { stopId: string; field: string; blob: Blob }>()
// az eltérés-fajta teljes neve, ahogy a csoportüzenetben is szerepel („Érvénytelen kód”, „Ne helyezd be”…)
export const fieldMsg = (field: string): string => STOP_FIELDS.find((f) => f.key === field)?.msg ?? field
export function rememberFieldBlob(id: string, stopId: string, field: string, blob: Blob): void {
  blobs.delete(id); blobs.set(id, { stopId, field, blob })
  while (blobs.size > MAX_REMEMBERED) { const oldest = blobs.keys().next().value; if (oldest === undefined) break; blobs.delete(oldest) }
}
export const forgetFieldBlob = (id: string): void => { blobs.delete(id) }
export const fieldBlob = (id: string): Blob | null => blobs.get(id)?.blob ?? null
export const hasFieldBlob = (id: string): boolean => blobs.has(id)
// egy megálló helyben meglévő képei (a még sorban állók is)
export function localFieldShots(stopId: string): { id: string; field: string }[] {
  return [...blobs.entries()].filter(([, v]) => v.stopId === stopId).map(([id, v]) => ({ id, field: v.field }))
}

// A megosztás sorrendje: a számlálók sorrendjében, fajtánként csoportosítva; a mentett és a helyben lévő kép nem duplázódik
export function fieldShareOrder(byField: Record<string, FieldPhoto[]> | undefined, local: { id: string; field: string }[]): { id: string; field: string }[] {
  const all = new Map<string, string>()
  for (const [field, list] of Object.entries(byField ?? {})) for (const p of list) all.set(p.id, field)
  for (const l of local) if (!all.has(l.id)) all.set(l.id, l.field)
  const order = STOP_FIELDS.map((f) => f.key as string)
  const rank = (f: string) => { const i = order.indexOf(f); return i < 0 ? 99 : i }
  return [...all.entries()].map(([id, field]) => ({ id, field })).sort((a, b) => rank(a.field) - rank(b.field))
}

// A csoportüzenet sora a képek sorrendjében: „Eltérés-fotók: Túlméretes, nem fér be 2 db · Ne helyezd be 1 db” — ebből látszik, melyik kép mi
export function fieldPhotoLine(list: { field: string }[]): string | null {
  if (list.length === 0) return null
  const counts = new Map<string, number>()
  for (const p of list) counts.set(p.field, (counts.get(p.field) ?? 0) + 1)
  return `Eltérés-fotók: ${[...counts.entries()].map(([f, n]) => `${fieldMsg(f)} ${n} db`).join(' · ')}`
}

// A megosztás képsora: fajtánként egy elválasztó kártya, utána annak a fajtának a képei. A kártyát a hívó adja
// (böngészőben rajzolt kép); ahol nem készíthető, a képek kártya nélkül, de ugyanebben a sorrendben mennek.
export function withGroupCards<T extends { field: string; blob: Blob }>(shots: T[], makeCard: (field: string, count: number) => Blob | null): Blob[] {
  const out: Blob[] = []
  let i = 0
  while (i < shots.length) {
    let j = i
    while (j < shots.length && shots[j].field === shots[i].field) j++
    const card = makeCard(shots[i].field, j - i)
    if (card) out.push(card)
    for (let k = i; k < j; k++) out.push(shots[k].blob)
    i = j
  }
  return out
}
