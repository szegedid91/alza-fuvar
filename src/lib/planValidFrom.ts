// A terv érvényességének kezdete: a fájl nevében álló dátum („Utod 26-11-27.xlsx” → 2026-11-27), ennek hiányában
// a feltöltés napja.
export function planValidFrom(v: { source: string | null; imported_at: string }): string {
  const m = (v.source ?? '').match(/(\d{2})-(\d{2})-(\d{2})/)
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(v.imported_at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
