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

// ---- Küldés a csoportba: az eltérés-fotók a kijelzőfotókkal EGY megosztásban mennek (így a WhatsApp egy albumba rakja
// őket), fajtánként egymás után, minden fajta előtt egy elválasztó kártyával. Ami a küldéskor még nem volt meg
// (később készült kép), azt az app utána külön felkínálja. ----

// az eltérés-fajta teljes neve, ahogy a csoportüzenetben is szerepel („Érvénytelen kód”, „Ne helyezd be”…)
export const fieldMsg = (field: string): string => STOP_FIELDS.find((f) => f.key === field)?.msg ?? field

// Közös, feliratkozható állapot: a most készült képek és az, hogy melyik kép ment már ki a csoportba.
let version = 0
const listeners = new Set<() => void>()
const bump = () => { version++; listeners.forEach((l) => l()) }
export function subscribeFieldShots(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb) } }
export const fieldShotsVersion = (): number => version

// A most készült képek a memóriában (a megosztást a böngésző csak koppintásra engedi, letöltésre várni akkor már nem lehet;
// a sorban álló, még fel nem töltött kép pedig máshonnan nem is érhető el). A legrégebbiek kiesnek, hogy ne nőjön a végtelenbe.
const MAX_REMEMBERED = 60
const blobs = new Map<string, { stopId: string; field: string; blob: Blob }>()
export function rememberFieldBlob(id: string, stopId: string, field: string, blob: Blob): void {
  blobs.delete(id); blobs.set(id, { stopId, field, blob })
  while (blobs.size > MAX_REMEMBERED) { const oldest = blobs.keys().next().value; if (oldest === undefined) break; blobs.delete(oldest) }
  bump()
}
export const forgetFieldBlob = (id: string): void => { if (blobs.delete(id)) bump() }
export const fieldBlob = (id: string): Blob | null => blobs.get(id)?.blob ?? null
export const hasFieldBlob = (id: string): boolean => blobs.has(id)
// egy megálló helyben meglévő képei (a még sorban állók is)
export function localFieldShots(stopId: string): { id: string; field: string }[] {
  return [...blobs.entries()].filter(([, v]) => v.stopId === stopId).map(([id, v]) => ({ id, field: v.field }))
}

// A küldés sorrendje: a számlálók sorrendjében, fajtánként csoportosítva; a mentett és a helyben lévő kép nem duplázódik
export function fieldShareOrder(byField: Record<string, FieldPhoto[]> | undefined, local: { id: string; field: string }[]): { id: string; field: string }[] {
  const all = new Map<string, string>()
  for (const [field, list] of Object.entries(byField ?? {})) for (const p of list) all.set(p.id, field)
  for (const l of local) if (!all.has(l.id)) all.set(l.id, l.field)
  const order = STOP_FIELDS.map((f) => f.key as string)
  const rank = (f: string) => { const i = order.indexOf(f); return i < 0 ? 99 : i }
  return [...all.entries()].map(([id, field]) => ({ id, field })).sort((a, b) => rank(a.field) - rank(b.field))
}

// Melyik kép ment már ki a csoportba — a készüléken jegyezzük (a WhatsAppból visszatérve az app újra is töltődhet).
// A kulcs „box-sent:” kezdetű, így a tesztnap újraindítása ezt is törli.
const sentKey = (stopId: string) => `box-sent:${stopId}:diff`
const sentCache = new Map<string, string[]>()
export function sentDiffIds(stopId: string): string[] {
  const hit = sentCache.get(stopId)
  if (hit) return hit
  let ids: string[] = []
  try { const raw = localStorage.getItem(sentKey(stopId)); const j: unknown = raw ? JSON.parse(raw) : []; if (Array.isArray(j)) ids = j.filter((x): x is string => typeof x === 'string') } catch { /* nincs tár / hibás adat: semmi nem számít elküldöttnek */ }
  sentCache.set(stopId, ids)
  return ids
}
export function markDiffSent(stopId: string, ids: string[]): void {
  const next = [...new Set([...sentDiffIds(stopId), ...ids])]
  sentCache.set(stopId, next)
  try { localStorage.setItem(sentKey(stopId), JSON.stringify(next)) } catch { /* nem kritikus */ }
  bump()
}

// „Még nem volt elküldve”: a megálló eltérés-fotói újra sorra kerülnek (a futár elölről küldi az egészet)
export function resetDiffSent(stopId: string): void {
  sentCache.set(stopId, [])
  try { localStorage.removeItem(sentKey(stopId)) } catch { /* nem kritikus */ }
  bump()
}

// A még el nem küldött képek fajtánként, a küldés sorrendjében — ezeket kínálja az app egymás után
export interface DiffGroup { field: string; ids: string[] }
export function pendingDiffGroups(order: { id: string; field: string }[], sent: string[]): DiffGroup[] {
  const done = new Set(sent)
  const out: DiffGroup[] = []
  for (const p of order) {
    if (done.has(p.id)) continue
    const last = out[out.length - 1]
    if (last && last.field === p.field) last.ids.push(p.id); else out.push({ field: p.field, ids: [p.id] })
  }
  return out
}

// A csoportüzenet sora a képek sorrendjében: „Eltérés-fotók: Érvénytelen kód 2 kép · Ne helyezd be 1 kép”
export function fieldPhotoLine(groups: DiffGroup[]): string | null {
  if (groups.length === 0) return null
  return `Eltérés-fotók: ${groups.map((g) => `${fieldMsg(g.field)} ${g.ids.length} kép`).join(' · ')}`
}

// A megosztás képsora: fajtánként egy elválasztó kártya, utána annak a fajtának a képei. A kártyát a hívó adja
// (böngészőben rajzolt kép); ahol nem készíthető, a képek kártya nélkül, de ugyanebben a sorrendben mennek.
export function withGroupCards(groups: { field: string; blobs: Blob[] }[], makeCard: (field: string, count: number) => Blob | null): Blob[] {
  const out: Blob[] = []
  for (const g of groups) {
    if (g.blobs.length === 0) continue
    const card = makeCard(g.field, g.blobs.length)
    if (card) out.push(card)
    out.push(...g.blobs)
  }
  return out
}
