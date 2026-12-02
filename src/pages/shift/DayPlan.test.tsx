// @vitest-environment jsdom
// Napi beosztás-nézet: járatonként egy sor; az éjszakaira beírt ember a szokásos autóját és a reggeli kört is megkapja,
// a csoportba szánt üzenet a beosztásból áll össze.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

type Row = { id: string; workspace_id: string; work_date: string; car_id: string; round: number; driver_id: string | null; loader_id: string | null; trainee_id: string | null; route_id: string | null; is_box: boolean }
const db: { shifts: Row[] } = { shifts: [] }
let seq = 0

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
      for (const x of Array.isArray(p) ? p : [p]) db.shifts.push({ ...(x as Row), loader_id: x.loader_id ?? null, trainee_id: x.trainee_id ?? null, route_id: x.route_id ?? null, id: `new-${++seq}`, is_box: x.is_box ?? x.car_id!.startsWith('b') })
      return Promise.resolve({ error: null })
    }
    b.maybeSingle = () => Promise.resolve({ data: rows()[0] ? { ...rows()[0] } : null, error: null })
    b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej)
    return b
  }
  return { supabase: { from } }
})
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'boss' } }) }))
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws' }) }))
vi.mock('../../hooks/useMembers', () => ({ useMembers: () => ({ data: [
  { id: 'a', full_name: 'Anna', email: null, role: 'crew' }, { id: 'b', full_name: 'Bela', email: null, role: 'crew' }, { id: 'm', full_name: 'Mari', email: null, role: 'crew' },
] }) }))
vi.mock('../../hooks/useCars', () => ({ useCars: () => ({ data: [
  { id: 'b1', plate: 'BOX-001', active: true, category_id: 'box', label: null }, { id: 'b2', plate: 'BOX-002', active: true, category_id: 'box', label: null },
  { id: 'x1', plate: 'XL-001', active: true, category_id: 'xl', label: null },
] }) }))
vi.mock('../../hooks/useCarCategories', () => ({ useCarCategories: () => ({ data: [{ id: 'box', name: 'Box', box_sheet: true, crew_size: 1 }, { id: 'xl', name: 'XL', box_sheet: false, crew_size: 2 }] }) }))
vi.mock('../../hooks/useRoutes', () => ({ useRoutes: () => ({ data: [
  { id: 'R', code: 'R', active: true, is_relief: false, sort_order: 1 }, { id: 'G', code: 'G', active: true, is_relief: false, sort_order: 2 },
] }) }))
vi.mock('../../hooks/useRealtime', () => ({ useRealtimeInvalidate: () => undefined }))
vi.mock('../../lib/toast', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('../../components/ConfirmButton', () => ({ default: ({ children, onConfirm }: { children: React.ReactNode; onConfirm: () => void }) => <button data-confirm onClick={onConfirm}>{children}</button> }))
// A névválasztó helyett egyszerű legördülő: a teszt a DOM-on át választ
vi.mock('../../components/PersonPicker', () => ({
  default: ({ value, onChange, options, placeholder, disabled }: { value: string; onChange: (id: string) => void; options: { id: string; label: string }[]; placeholder: string; disabled?: boolean }) => (
    <select data-ph={placeholder} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('../../lib/labels', async (orig) => ({ ...(await orig<typeof import('../../lib/labels')>()), todayISO: () => '2026-12-02' }))

import DayPlan from './DayPlan'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 10)) })
const choose = async (el: HTMLSelectElement | undefined, v: string) => { await act(async () => { el!.value = v; el!.dispatchEvent(new Event('change', { bubbles: true })) }); await settle() }
const D = '2026-12-03'
const row = (car_id: string, work_date: string, round: number, driver_id: string, route_id: string | null, is_box = true): Row =>
  ({ id: `r-${car_id}-${work_date}-${round}`, workspace_id: 'ws', work_date, car_id, round, driver_id, loader_id: null, trainee_id: null, route_id, is_box })
const saved = (car: string, round: number) => db.shifts.find((r) => r.work_date === D && r.car_id === car && r.round === round)
const boxRows = () => [...host.querySelectorAll('.dp-row.box')]
const badges = () => boxRows().map((r) => r.querySelector('.dp-badge')?.textContent)
const nightOf = (i: number) => boxRows()[i].querySelector<HTMLSelectElement>('select[data-ph="Éjszakára"]')!
const message = () => host.querySelector<HTMLTextAreaElement>('textarea.dp-msg')?.value ?? ''

async function mount() {
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(<QueryClientProvider client={qc}><DayPlan initialDay={D} /></QueryClientProvider>) })
  await settle()
}
beforeEach(() => { db.shifts = []; seq = 0 })
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

describe('DayPlan — napi beosztás járatonként', () => {
  it('üres napon minden járatnak van sora; a szokásos XL autó fel van kínálva', async () => {
    db.shifts = [row('x1', '2026-12-01', 1, 'm', null, false)]
    await mount()
    expect(badges()).toEqual(['R', 'G'])
    expect([...host.querySelectorAll('.dp-plate')].map((e) => e.firstChild?.textContent)).toEqual(['XL-001'])
    expect(message()).toBe('')
  })

  it('egy név az éjszakai R járatra → a szokásos autója, az R járat és a reggeli G is beíródik', async () => {
    // a múltból: Anna a BOX-002-vel ment, R után G-t vitt
    db.shifts = [row('b2', '2026-12-01', 1, 'a', 'R'), row('b2', '2026-12-01', 2, 'a', 'G')]
    await mount()
    await choose(nightOf(0), 'a')
    expect(saved('b2', 1)).toMatchObject({ driver_id: 'a', route_id: 'R' })
    expect(saved('b2', 2)).toMatchObject({ driver_id: 'a', route_id: 'G' })
    expect(saved('b1', 1)).toBeUndefined()
    expect(message()).toContain('Anna 2kör R + G')
    expect(message().startsWith('Sziasztok Beosztás 12.03')).toBe(true)
    // a G járatra éjszakára még nincs ember → figyelmeztet
    expect(host.querySelector('.alert.warn')?.textContent).toContain('szerda este: G járat: nincs rajta ember')
  })

  it('más viszi a reggelit: a reggeli sor átírható, az éjszakai marad', async () => {
    db.shifts = [row('b1', D, 1, 'a', 'R'), row('b1', D, 2, 'a', 'G')]
    await mount()
    const morning = boxRows()[0].querySelectorAll<HTMLSelectElement>('select[data-ph]')[1]
    await choose(morning, 'b')
    expect(saved('b1', 1)?.driver_id).toBe('a')
    expect(saved('b1', 2)?.driver_id).toBe('b')
    expect(message()).toContain('Anna 1kör R (éjszakai)')
    expect(message()).toContain('Bela 1kör G (reggeli)')
  })

  it('XL páros beírása és a sor törlése', async () => {
    db.shifts = [row('x1', '2026-12-01', 1, 'm', null, false), row('b1', D, 1, 'a', 'R'), row('b1', D, 2, 'a', 'G')]
    await mount()
    const xl = host.querySelector('.dp-row:not(.box)')!
    await choose(xl.querySelector<HTMLSelectElement>('select[data-ph="Sofőr"]')!, 'm')
    await choose(host.querySelector('.dp-row:not(.box)')!.querySelector<HTMLSelectElement>('select[data-ph="Rakodó"]')!, 'b')
    expect(db.shifts.find((r) => r.work_date === D && r.car_id === 'x1')).toMatchObject({ driver_id: 'm', loader_id: 'b', is_box: false })
    expect(message()).toContain('XXL\nMari\nBela\nBOX')
    await act(async () => { boxRows()[0].querySelector<HTMLButtonElement>('button[data-confirm]')!.click() })
    await settle()
    expect(saved('b1', 1)).toBeUndefined()
    expect(saved('b1', 2)).toBeUndefined()
    // az XL sor törlése ugyanúgy, a sor alján
    await act(async () => { host.querySelector('.dp-row:not(.box)')!.querySelector<HTMLButtonElement>('button[data-confirm]')!.click() })
    await settle()
    expect(db.shifts.find((r) => r.work_date === D && r.car_id === 'x1')).toBeUndefined()
  })

  it('a kézzel hozzáadott üres sor és az üres XL autó levehető a listáról', async () => {
    db.shifts = [row('x1', '2026-12-01', 1, 'm', null, false)]
    await mount()
    const click = (el: Element | null | undefined) => act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    const button = (text: string) => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(text))
    const inRow = (r: Element, text: string) => [...r.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes(text))
    await click(button('Még egy sor'))
    expect(badges()).toEqual(['R', 'G', '–'])
    await click(inRow(boxRows()[2], 'sor levétele'))
    expect(badges()).toEqual(['R', 'G'])
    // a ki nem osztott járat üres sora is levehető (pl. aznap nem megy a G)
    await click(inRow(boxRows()[1], 'sor levétele'))
    expect(badges()).toEqual(['R'])
    // a szokásos (üres) XL autó levétele — ugyanott, a sor alján
    expect(host.querySelectorAll('.dp-plate').length).toBe(1)
    await click(inRow(host.querySelector('.dp-row:not(.box)')!, 'sor levétele'))
    expect(host.querySelectorAll('.dp-plate').length).toBe(0)
    expect(db.shifts.length).toBe(1) // adat nem változott
  })
})
