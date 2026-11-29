// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { BoxStop } from '../lib/boxSheet'

const submitted: { table: string; values: Record<string, unknown> }[] = []
vi.mock('../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws-1' }) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'u-1' } }) }))
vi.mock('../lib/outbox', () => ({
  submitNow: async (rec: { table: string; values: Record<string, unknown> }) => { submitted.push({ table: rec.table, values: rec.values }); return { queued: false } },
}))
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))
// A kamera helyett egy gomb: megnyomva „elkészül” a kép
vi.mock('./CameraCapture', () => ({
  default: ({ onCapture, onCancel }: { onCapture: (b: Blob, url: string) => void; onCancel: () => void }) => (
    <div>
      <button data-testid="camera" onClick={() => onCapture(new Blob(['x'], { type: 'image/jpeg' }), 'blob:kep')}>exponál</button>
      <button data-testid="camera-cancel" onClick={onCancel}>mégse</button>
    </div>
  ),
}))

import DiffCapture from './DiffCapture'
import { forgetFieldBlob, localFieldShots } from '../lib/stopFieldPhotos'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const onPatch = vi.fn()
const stop = { id: 'stop-D', box_code: 'AB1', box_name: 'Teszt', placed: 0, missorted: 0, nf: 0, oversize: 0, shortage: 0, returned: 0, invalid_code: 0, do_not_place: 0, cancelled: 0, left_on_car: 0 } as unknown as BoxStop
const click = (el: Element | null | undefined) => act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)) })
const btn = (text: string) => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(text))

beforeEach(async () => {
  submitted.length = 0; onPatch.mockReset()
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(<QueryClientProvider client={qc}><DiffCapture stop={stop} onPatch={onPatch} /></QueryClientProvider>) })
})
afterEach(async () => {
  await act(async () => root.unmount()); host.remove()
  for (const s of localFieldShots('stop-D')) forgetFieldBlob(s.id)
})

describe('Eltérés fotó — előbb a fotó, utána a fajta', () => {
  it('egy gomb a kamera, a fotó után egy koppintás a fajta; a hibák vegyesen is jöhetnek, a számláló magától lép', async () => {
    expect(btn('Eltérés fotó')?.textContent).toContain('hibás csomag')
    // 1. hiba: „Ne helyezd be”
    await click(btn('Eltérés fotó'))
    await click(host.querySelector('[data-testid="camera"]'))
    expect(host.textContent).toContain('Milyen eltérés?')
    // a három leggyakoribb fajta elöl áll
    const labels = [...host.querySelectorAll('.diff-pick-btn')].map((b) => b.textContent)
    expect(labels.slice(0, 3)).toEqual(['Érvénytelen kód', 'Ne helyezd be', 'Nem fért be (nincs szabad fiók)'])
    expect(labels).toHaveLength(9)
    await click(btn('Ne helyezd be'))
    await settle()
    expect(host.textContent).toContain('Elmentve')
    expect(submitted).toHaveLength(1)
    expect(submitted[0].table).toBe('box_stop_field_photos')
    expect(submitted[0].values).toMatchObject({ stop_id: 'stop-D', field: 'do_not_place', workspace_id: 'ws-1', created_by: 'u-1' })
    expect(onPatch).toHaveBeenLastCalledWith({ do_not_place: 1 })

    // 2. hiba más fajta: „Érvénytelen kód” — egy koppintás a következő fotóig
    await click(btn('Még egy fotó'))
    await click(host.querySelector('[data-testid="camera"]'))
    await click(btn('Érvénytelen kód'))
    await settle()
    expect(submitted[1].values).toMatchObject({ field: 'invalid_code' })
    expect(onPatch).toHaveBeenLastCalledWith({ invalid_code: 1 })

    // 3. hiba megint „Ne helyezd be”: a számláló kettőre lép (ahány fotó van a fajtából)
    await click(btn('Még egy fotó'))
    await click(host.querySelector('[data-testid="camera"]'))
    await click(btn('Ne helyezd be'))
    await settle()
    expect(onPatch).toHaveBeenLastCalledWith({ do_not_place: 2 })
    expect(submitted).toHaveLength(3)

    // kész: a gomb mutatja, hány kép van eddig
    await click(btn('Kész'))
    expect(host.textContent).not.toContain('Elmentve')
    expect(btn('Eltérés fotó')?.textContent).toContain('eddig 3 kép')
  })

  it('a fotó eldobható mentés nélkül, és újra is fotózható', async () => {
    await click(btn('Eltérés fotó'))
    await click(host.querySelector('[data-testid="camera"]'))
    await click(btn('Újra fotózom'))
    expect(host.querySelector('[data-testid="camera"]')).not.toBeNull()
    await click(host.querySelector('[data-testid="camera"]'))
    await click(btn('Mégse'))
    await settle()
    expect(submitted).toHaveLength(0)
    expect(onPatch).not.toHaveBeenCalled()
    expect(host.textContent).not.toContain('Milyen eltérés?')
  })
})
