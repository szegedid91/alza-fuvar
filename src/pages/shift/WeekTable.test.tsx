// @vitest-environment jsdom
// Heti beosztás-tábla — Box-autó: minden napnak REGGELI és ÉJSZAKAI helye van, a kör a saját naptári napján látszik
// (az éjszakai az indulás estéjén), és az éjszakaira beírt ember magától megkapja a másnap reggelit is.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

type Row = { id: string; workspace_id: string; work_date: string; car_id: string; round: number; driver_id: string | null; loader_id: string | null; trainee_id: string | null; route_id: string | null; is_box: boolean }
const db: { shifts: Row[] } = { shifts: [] }
const pickers: Record<string, (id: string) => void> = {}
let seq = 0

// Minimális Supabase-utánzat: a `shifts` tábla a memóriában él (szűrés: eq / gte / lte / lt / in)
vi.mock('../../lib/supabase', () => {
  const match = (r: Record<string, unknown>, f: [string, string, unknown][]) => f.every(([op, col, v]) =>
    op === 'eq' ? r[col] === v : op === 'gte' ? String(r[col]) >= String(v) : op === 'lte' ? String(r[col]) <= String(v)
      : op === 'lt' ? String(r[col]) < String(v) : op === 'in' ? (v as unknown[]).includes(r[col]) : true)
  const from = (table: string) => {
    const st = { op: 'select', payload: undefined as Record<string, unknown> | undefined, f: [] as [string, string, unknown][] }
    const rows = () => (table === 'shifts' ? db.shifts.filter((r) => match(r, st.f)) : [])
    const run = () => {
      if (table !== 'shifts') return { data: [], error: null }
      if (st.op === 'update') { for (const r of rows()) Object.assign(r, st.payload); return { data: null, error: null } }
      if (st.op === 'delete') { const gone = new Set(rows().map((r) => r.id)); db.shifts = db.shifts.filter((r) => !gone.has(r.id)); return { data: null, error: null } }
      return { data: rows().map((r) => ({ ...r })), error: null }
    }
    const b: Record<string, unknown> = {}
    for (const m of ['eq', 'gte', 'lte', 'lt', 'in']) b[m] = (col: string, v: unknown) => { st.f.push([m, col, v]); return b }
    for (const m of ['select', 'not', 'order', 'or']) b[m] = () => b
    b.update = (p: Record<string, unknown>) => { st.op = 'update'; st.payload = p; return b }
    b.delete = () => { st.op = 'delete'; return b }
    b.upsert = (p: Partial<Row> | Partial<Row>[]) => {
      for (const x of Array.isArray(p) ? p : [p]) db.shifts.push({ ...(x as Row), loader_id: x.loader_id ?? null, trainee_id: x.trainee_id ?? null, route_id: x.route_id ?? null, id: `new-${++seq}`, is_box: x.is_box ?? true })
      return Promise.resolve({ error: null })
    }
    b.maybeSingle = () => Promise.resolve({ data: rows()[0] ? { ...rows()[0] } : null, error: null })
    b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej)
    return b
  }
  return { supabase: { from, rpc: () => Promise.resolve({ error: null }) } }
})
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'boss' } }) }))
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws' }) }))
vi.mock('../../hooks/useMembers', () => ({ useMembers: () => ({ data: [
  { id: 'a', full_name: 'Anna', email: null, role: 'crew' }, { id: 'b', full_name: 'Bela', email: null, role: 'crew' }, { id: 't', full_name: 'Tanulo', email: null, role: 'crew' },
] }) }))
vi.mock('../../hooks/useCars', () => ({ useCars: () => ({ data: [
  { id: 'c1', plate: 'BOX-001', active: true, category_id: 'cat', label: null, category: { box_sheet: true } },
  // vegyes autó: nincs kategóriája, naponként Box vagy XL
  { id: 'mx', plate: 'MIX-001', active: true, category_id: null, label: null, category: null },
] }) }))
vi.mock('../../hooks/useCarCategories', () => ({ useCarCategories: () => ({ data: [{ id: 'cat', name: 'Box', box_sheet: true, crew_size: 1 }] }) }))
vi.mock('../../hooks/useRoutes', () => ({ useRoutes: () => ({ data: [{ id: 'R', code: 'R', active: true }, { id: 'G', code: 'G', active: true }, { id: 'I', code: 'I', active: true }] }) }))
vi.mock('../../hooks/useRealtime', () => ({ useRealtimeInvalidate: () => undefined }))
vi.mock('../../lib/names', () => ({ resolveNames: async () => ({}) }))
vi.mock('../../lib/push', () => ({ sendPush: async () => 0 }))
vi.mock('../../components/CarTimeline', () => ({ default: () => null }))
vi.mock('../../components/CrewDaysCard', () => ({ default: ({ rows }: { rows: { name: string; count: number }[] }) => <div data-days={rows.map((r) => `${r.name}:${r.count}`).join(',')} /> }))
vi.mock('../../components/ConfirmButton', () => ({ default: () => null }))
// A névválasztó helyett egyszerű mező: az értéke látszik, a választást a teszt a `pickers` táblán át adja meg
vi.mock('../../components/PersonPicker', () => ({
  default: ({ value, onChange, inputData }: { value: string; onChange: (id: string) => void; inputData?: Record<string, string> }) => {
    const key = inputData?.['data-wk'] ?? ''
    pickers[key] = onChange
    return <input readOnly data-wk={key} value={value} />
  },
}))
vi.mock('../../lib/labels', async (orig) => ({ ...(await orig<typeof import('../../lib/labels')>()), todayISO: () => '2026-12-02' }))

import WeekTable from './WeekTable'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 10)) })
const field = (key: string) => host.querySelector<HTMLInputElement>(`input[data-wk="${key}"]`)
// A hét: 2026-11-30 (hétfő, 0) … 12-06 (vasárnap, 6). Box napon az 1. hely a REGGELI, a 2. az ÉJSZAKAI.
const MORNING = 1, NIGHT = 2
const row = (work_date: string, round: number, driver_id: string, route_id: string | null = null, trainee_id: string | null = null): Row =>
  ({ id: `r-${work_date}-${round}`, workspace_id: 'ws', work_date, car_id: 'c1', round, driver_id, loader_id: null, trainee_id, route_id, is_box: true })
const saved = (work_date: string, round: number) => db.shifts.find((r) => r.work_date === work_date && r.round === round)
const mix = (work_date: string, round: number, driver_id: string, is_box: boolean): Row => ({ ...row(work_date, round, driver_id), id: `m-${work_date}-${round}`, car_id: 'mx', is_box })

async function mount() {
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(<QueryClientProvider client={qc}><WeekTable /></QueryClientProvider>) })
  await settle()
}

beforeEach(() => { db.shifts = []; seq = 0; for (const k of Object.keys(pickers)) delete pickers[k] })
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

describe('WeekTable — Box-műszak naptári nap szerint', () => {
  it('a kedd munkanap 1. köre HÉTFŐ este látszik (éjszakai), a 2. köre KEDD reggel', async () => {
    db.shifts = [row('2026-12-01', 1, 'a', 'R'), row('2026-12-01', 2, 'a', 'G')]
    await mount()
    expect(field(`c1|0|${NIGHT}|driver_id`)?.value).toBe('a') // hétfő este
    expect(field(`c1|1|${MORNING}|driver_id`)?.value).toBe('a') // kedd reggel
    expect(field(`c1|0|${MORNING}|driver_id`)?.value).toBe('') // hétfő reggel üres
    expect(field(`c1|1|${NIGHT}|driver_id`)?.value).toBe('') // kedd este üres
    // a két hely össze van kötve: mindkettőnél ott a nyíl
    expect(host.querySelectorAll('.wk-slot-link').length).toBe(2)
    expect([...host.querySelectorAll('.wk-slot-label')].map((e) => e.textContent).slice(0, 2)).toEqual(['Reggeli', 'Éjszakai'])
    // a „Napok ezen a héten” naptári nap szerint számol: hétfő (este) + kedd (reggel) = 2 nap
    expect(host.querySelector('[data-days]')?.getAttribute('data-days')).toContain('Anna:2')
  })

  it('a vasárnap esti éjszakai kör a KÖVETKEZŐ hétfő munkanapjára mentődik, és a vasárnapi cellában látszik', async () => {
    db.shifts = [row('2026-11-30', 2, 'b')] // hogy az autó sora látsszon a héten
    await mount()
    await act(async () => { pickers[`c1|6|${NIGHT}|driver_id`]('a') })
    await settle()
    expect(saved('2026-12-07', 1)?.driver_id).toBe('a')
    expect(saved('2026-12-07', 2)?.driver_id).toBe('a')
    expect(field(`c1|6|${NIGHT}|driver_id`)?.value).toBe('a')
  })

  it('egy beírás az éjszakaira → a másnap reggeli is az övé; a járat-pár is előtöltődik', async () => {
    // minta a múltból: R után G
    db.shifts = [row('2026-12-01', 1, 'a', 'R'), row('2026-12-01', 2, 'a', 'G')]
    await mount()
    await act(async () => { pickers[`c1|2|${NIGHT}|driver_id`]('b') }) // szerda este
    await settle()
    expect(saved('2026-12-03', 1)?.driver_id).toBe('b')
    expect(saved('2026-12-03', 2)?.driver_id).toBe('b') // csütörtök reggel
    expect(field(`c1|3|${MORNING}|driver_id`)?.value).toBe('b')
    // az éjszakai járat kiválasztása: R → a reggeli G lesz
    const nightRoute = [...host.querySelectorAll<HTMLSelectElement>('select[title="Éjszakai járat"]')][2]
    await act(async () => { nightRoute.value = 'R'; nightRoute.dispatchEvent(new Event('change', { bubbles: true })) })
    await settle()
    expect(saved('2026-12-03', 1)?.route_id).toBe('R')
    expect(saved('2026-12-03', 2)?.route_id).toBe('G')
  })

  it('más viszi a reggelit: az átírt reggeli megmarad, ha később az éjszakai embere változik', async () => {
    db.shifts = [row('2026-12-03', 1, 'a'), row('2026-12-03', 2, 'a')]
    await mount()
    await act(async () => { pickers[`c1|3|${MORNING}|driver_id`]('b') }) // csütörtök reggel: Béla
    await settle()
    expect(saved('2026-12-03', 2)?.driver_id).toBe('b')
    await act(async () => { pickers[`c1|2|${NIGHT}|driver_id`]('t') }) // szerda este: másik ember
    await settle()
    expect(saved('2026-12-03', 1)?.driver_id).toBe('t')
    expect(saved('2026-12-03', 2)?.driver_id).toBe('b')
  })

  it('csak éjszakai: a reggeli kiürítése után az éjszakai megmarad; az éjszakai törlése az összekötött reggelit is viszi', async () => {
    db.shifts = [row('2026-12-03', 1, 'a'), row('2026-12-03', 2, 'a'), row('2026-12-05', 1, 'b'), row('2026-12-05', 2, 'b')]
    await mount()
    await act(async () => { pickers[`c1|3|${MORNING}|driver_id`]('') })
    await settle()
    expect(saved('2026-12-03', 1)?.driver_id).toBe('a')
    expect(saved('2026-12-03', 2)).toBeUndefined()
    await act(async () => { pickers[`c1|4|${NIGHT}|driver_id`]('') }) // péntek este törlése
    await settle()
    expect(saved('2026-12-05', 1)).toBeUndefined()
    expect(saved('2026-12-05', 2)).toBeUndefined()
  })

  it('vegyes autó: a másnapi XL páros NEM jelenik meg előző esti éjszakai körként, és az a hely nem írható', async () => {
    // hétfő: Box nap (reggeli kör), kedd: XL páros ugyanazon az autón
    db.shifts = [mix('2026-11-30', 2, 'a', true), mix('2026-12-01', 1, 'b', false)]
    await mount()
    expect(field(`mx|0|${MORNING}|driver_id`)?.value).toBe('a') // hétfő reggel
    expect(field(`mx|0|${NIGHT}|driver_id`)?.value).toBe('') // hétfő este: üres, nem a keddi XL sofőr
    expect(field('mx|1|1|driver_id')?.value).toBe('b') // kedd: XL páros
    // a foglalt esti helyre írás nem ment semmit, és szól
    await act(async () => { pickers[`mx|0|${NIGHT}|driver_id`]('t') })
    await settle()
    expect(db.shifts.find((r) => r.car_id === 'mx' && r.work_date === '2026-12-01' && r.round === 1)).toMatchObject({ driver_id: 'b', is_box: false })
    expect(host.querySelector('.alert.error')?.textContent).toContain('másnapra XL páros van beírva')
  })

  it('vegyes autó: az esti éjszakai kör a másnapi cellában nem látszik XL párosként (a nap Box nap lesz)', async () => {
    db.shifts = [mix('2026-12-01', 1, 'a', true), mix('2026-12-01', 2, 'a', true)]
    await mount()
    expect(field(`mx|0|${NIGHT}|driver_id`)?.value).toBe('a') // hétfő este
    expect(field(`mx|1|${MORNING}|driver_id`)?.value).toBe('a') // kedd reggel
    expect([...host.querySelectorAll('button[aria-pressed]')].map((b) => b.textContent).slice(0, 2)).toEqual(['Box', 'Box'])
  })
})
