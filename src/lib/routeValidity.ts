// Járat érvényessége: mettől meddig él egy járat. A nap a BEOSZTÁS napja (munkanap, work_date) — az előző este
// induló éjszakai kör is a másnaphoz tartozik. Üres dátum = nincs korlát; active=false = kézzel kivezetve.
export interface Validity { active: boolean; valid_from?: string | null; valid_to?: string | null }

export const routeLiveOn = (r: Validity, day: string): boolean =>
  r.active && (!r.valid_from || r.valid_from <= day) && (!r.valid_to || r.valid_to >= day)
// él-e legalább egy napon az időszakban
export const routeLiveBetween = (r: Validity, from: string, to: string): boolean =>
  r.active && (!r.valid_from || r.valid_from <= to) && (!r.valid_to || r.valid_to >= from)

export type RoutePhase = 'live' | 'upcoming' | 'ended' | 'off'
export const PHASE_LABEL: Record<RoutePhase, string> = { live: 'Most él', upcoming: 'Később indul', ended: 'Megszűnt', off: 'Kivezetve' }
export const routePhase = (r: Validity, today: string): RoutePhase =>
  !r.active ? 'off' : r.valid_from && r.valid_from > today ? 'upcoming' : r.valid_to && r.valid_to < today ? 'ended' : 'live'

export const dotDate = (iso: string): string => `${iso.replace(/-/g, '.')}.`
export function validityText(r: Pick<Validity, 'valid_from' | 'valid_to'>): string {
  return [r.valid_from ? `első nap: ${dotDate(r.valid_from)}` : null, r.valid_to ? `utolsó nap: ${dotDate(r.valid_to)}` : null].filter(Boolean).join(' · ')
}

// Azonos állapotú és dátumú járatok egy csoportban (pl. R, G, I, J utolsó napja; S, T, U, AB első napja)
export interface ValidityGroup<T> { key: string; phase: RoutePhase; valid_from: string | null; valid_to: string | null; routes: T[] }
export function groupByValidity<T extends Validity & { code: string; sort_order?: number | null }>(routes: T[], today: string): ValidityGroup<T>[] {
  const rank: Record<RoutePhase, number> = { live: 0, upcoming: 1, ended: 2, off: 3 }
  const groups = new Map<string, ValidityGroup<T>>()
  for (const r of [...routes].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.code.localeCompare(b.code, 'hu'))) {
    const phase = routePhase(r, today), valid_from = r.valid_from ?? null, valid_to = r.valid_to ?? null
    const key = `${phase}|${valid_from ?? ''}|${valid_to ?? ''}`
    if (!groups.has(key)) groups.set(key, { key, phase, valid_from, valid_to, routes: [] })
    groups.get(key)!.routes.push(r)
  }
  return [...groups.values()].sort((a, b) => rank[a.phase] - rank[b.phase]
    || (a.phase === 'ended' ? (b.valid_to ?? '').localeCompare(a.valid_to ?? '') : (a.valid_from ?? '').localeCompare(b.valid_from ?? '')))
}
