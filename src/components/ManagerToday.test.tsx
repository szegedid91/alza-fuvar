// @vitest-environment jsdom
// A vezető kezdőlapjának „Ma” kártyája: kik dolgoznak és hol tartanak, mi vár a vezetőre, kész-e a holnapi beosztás.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const tables: Record<string, Record<string, unknown>[]> = { shifts: [], check_ins: [], status_events: [] }
vi.mock('../lib/supabase', () => {
  const from = (table: string) => {
    const f: [string, string, unknown][] = []
    const b: Record<string, unknown> = {}
    for (const m of ['eq', 'in']) b[m] = (col: string, v: unknown) => { f.push([m, col, v]); return b }
    for (const m of ['select', 'order']) b[m] = () => b
    b.then = (res: (v: unknown) => unknown) => Promise.resolve({
      data: (tables[table] ?? []).filter((r) => f.every(([op, col, v]) => (op === 'eq' ? r[col] === v || col === 'workspace_id' : (v as unknown[]).includes(r[col])))), error: null,
    }).then(res)
    return b
  }
  return { supabase: { from } }
})
vi.mock('../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws' }) }))
vi.mock('../hooks/useCars', () => ({ useCars: () => ({ data: [{ id: 'b1', plate: 'BOX-001', category_id: 'box' }, { id: 'x1', plate: 'XL-001', category_id: 'xl' }] }) }))
vi.mock('../hooks/useCarCategories', () => ({ useCarCategories: () => ({ data: [{ id: 'box', box_sheet: true, crew_size: 1 }, { id: 'xl', box_sheet: false, crew_size: 2 }] }) }))
vi.mock('../hooks/useRoutes', () => ({ useRoutes: () => ({ data: [{ id: 'R', code: 'R', active: true, is_relief: false, sort_order: 1 }, { id: 'G', code: 'G', active: true, is_relief: false, sort_order: 2 }] }) }))
vi.mock('../lib/names', () => ({ resolveNames: async () => ({ a: 'Dömsödi Dávid', m: 'Mezei Sándor', f: 'Fazekas Ákos' }) }))
vi.mock('../lib/workDay', () => ({ operationalDayISO: () => '2026-12-02' }))

import ManagerToday from './ManagerToday'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLDivElement
let root: Root
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

const shift = (car_id: string, work_date: string, round: number, driver_id: string, loader_id: string | null, route_id: string | null, is_box: boolean) =>
  ({ id: `${car_id}-${work_date}-${round}`, car_id, work_date, round, driver_id, loader_id, trainee_id: null, route_id, is_box })

async function mount(counts = { pending: 0, issues: 0, help: 0, boxNotes: 0, swaps: 0 }) {
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(<MemoryRouter><QueryClientProvider client={qc}><ManagerToday counts={counts} /></QueryClientProvider></MemoryRouter>) })
  await act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 10)) })
}

describe('ManagerToday', () => {
  it('a mai párosok állapottal, a teendők számmal, a holnapi beosztás figyelmeztetéssel', async () => {
    tables.shifts = [
      shift('b1', '2026-12-02', 1, 'a', null, 'R', true), shift('b1', '2026-12-02', 2, 'a', null, 'G', true),
      shift('x1', '2026-12-02', 1, 'm', 'f', null, false),
      shift('b1', '2026-12-03', 1, 'a', null, 'R', true), // holnap: a G járatra nincs ember
    ]
    tables.check_ins = [{ user_id: 'a', car_id: 'b1', work_date: '2026-12-02', checked_in_at: 't', checked_out_at: null }]
    tables.status_events = [{ user_id: 'a', work_date: '2026-12-02', kind: 'arrived', at: '1' }, { user_id: 'a', work_date: '2026-12-02', kind: 'departed', at: '2' }]
    await mount({ pending: 0, issues: 2, help: 0, boxNotes: 0, swaps: 1 })
    const rows = [...host.querySelectorAll('.mt-row')].map((r) => r.textContent)
    expect(rows[0]).toContain('BOX-001')
    expect(rows[0]).toContain('R + G')
    expect(rows[0]).toContain('úton · éjszakai kör')
    expect(rows[1]).toContain('XL-001')
    expect(rows[1]).toContain('még nem jelzett')
    const chips = [...host.querySelectorAll('.chip')].map((c) => c.textContent)
    expect(chips).toEqual(['2 nyitott autó-hiba', '1 cserekérés'])
    expect(host.textContent).toContain('Holnapi beosztás · csütörtök, 12.03.')
    expect(host.textContent).toContain('1 autó beosztva, 1 dolgot nézz meg')
    expect(host.textContent).toContain('szerda este: G járat: nincs rajta ember')
    expect(host.querySelector('a[href="/beosztas-szerkeszto?nap=2026-12-03"]')).not.toBeNull()
  })

  it('üres nap: nincs beosztás, nincs teendő, a holnap még nincs megírva', async () => {
    tables.shifts = []; tables.check_ins = []; tables.status_events = []
    await mount()
    expect(host.textContent).toContain('Erre a munkanapra nincs beosztás.')
    expect(host.textContent).toContain('Most nincs teendő.')
    expect(host.textContent).toContain('még nincs megírva')
  })
})
