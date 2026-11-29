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
