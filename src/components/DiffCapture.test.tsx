// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { BoxStop } from '../lib/boxSheet'

const submitted: { table: string; values: Record<string, unknown> }[] = []
const stopTrack = vi.fn()
vi.mock('../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws-1' }) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'u-1' } }) }))
vi.mock('../lib/outbox', () => ({
  submitNow: async (rec: { table: string; values: Record<string, unknown> }) => { submitted.push({ table: rec.table, values: rec.values }); return { queued: false } },
}))
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))
// álkamera: a „kép” azonnal megvan
vi.mock('../lib/camera', () => ({ getCameraStream: async () => ({ getTracks: () => [{ stop: stopTrack }] }) }))
vi.mock('../lib/image', () => ({ captureVideoFrame: async () => new Blob(['x'], { type: 'image/jpeg' }) }))
vi.mock('./TestCameraPick', () => ({ default: () => null }))

import DiffCapture from './DiffCapture'
import { forgetFieldBlob, localFieldShots } from '../lib/stopFieldPhotos'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// a tesztkörnyezet videója nem tud lejátszani — a kamera ettől még „elindul”
HTMLMediaElement.prototype.play = () => Promise.resolve()

let host: HTMLDivElement
let root: Root
const onPatch = vi.fn()
const stop = { id: 'stop-D', box_code: 'AB1', box_name: 'Teszt', placed: 0, missorted: 0, nf: 0, oversize: 0, shortage: 0, returned: 0, invalid_code: 0, do_not_place: 0, cancelled: 0, left_on_car: 0 } as unknown as BoxStop
const click = (el: Element | null | undefined) => act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })); await new Promise((r) => setTimeout(r, 15)) })
const btn = (text: string) => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(text))
const camButtons = () => [...host.querySelectorAll('.diff-cam-btn')].map((b) => b.textContent)

beforeEach(async () => {
  submitted.length = 0; onPatch.mockReset(); stopTrack.mockReset()
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(<QueryClientProvider client={qc}><DiffCapture stop={stop} onPatch={onPatch} /></QueryClientProvider>) })
})
afterEach(async () => {
  await act(async () => root.unmount()); host.remove()
  for (const s of localFieldShots('stop-D')) forgetFieldBlob(s.id)
})

describe('Eltérés fotó — a fajta gombja az exponáló gomb', () => {
  it('a kamera alatt a három leggyakoribb fajta áll; egy koppintás fotóz és el is teszi a képet, a kamera nyitva marad', async () => {
    expect(btn('Eltérés fotó')?.textContent).toContain('hibás csomag')
    await click(btn('Eltérés fotó'))
    expect(camButtons()).toEqual(['Érvénytelen kód', 'Ne helyezd be', 'Nem fért be (nincs szabad fiók)', 'Más…'])

    // 1. hiba: egy koppintás = fotó + fajta
    await click(btn('Ne helyezd be'))
    expect(submitted).toHaveLength(1)
    expect(submitted[0].table).toBe('box_stop_field_photos')
    expect(submitted[0].values).toMatchObject({ stop_id: 'stop-D', field: 'do_not_place', workspace_id: 'ws-1', created_by: 'u-1' })
    expect(onPatch).toHaveBeenLastCalledWith({ do_not_place: 1 })
    expect(host.querySelector('.diff-cam-last')?.textContent).toContain('Ne helyezd be · 1. kép')
    // a kamera nyitva maradt: a következő hiba megint egy koppintás, más fajta is lehet
    await click(btn('Érvénytelen kód'))
    expect(submitted[1].values).toMatchObject({ field: 'invalid_code' })
    expect(onPatch).toHaveBeenLastCalledWith({ invalid_code: 1 })
    // megint „ne helyezd be”: a számláló kettőre lép, akkor is, ha a megálló adata még nem frissült
    await click(btn('Ne helyezd be'))
    expect(onPatch).toHaveBeenLastCalledWith({ do_not_place: 2 })
    expect(host.querySelector('.diff-cam-last')?.textContent).toContain('Ne helyezd be · 2. kép')
    expect(submitted).toHaveLength(3)

    // kész: a kamera bezár és leáll, a gomb mutatja, hány kép van eddig
    expect(btn('Kész')?.textContent).toContain('3 kép')
    await click(btn('Kész'))
    expect(host.querySelector('.camera-overlay')).toBeNull()
    expect(stopTrack).toHaveBeenCalled()
    expect(btn('Eltérés fotó')?.textContent).toContain('eddig 3 kép')
  })

  it('a ritkább fajták a „Más” gomb mögött vannak; választás után a gyakoriak jönnek vissza', async () => {
    await click(btn('Eltérés fotó'))
    await click(btn('Más…'))
    expect(camButtons()).toEqual(['Túlméretes, nem fér be', 'Törölt csomag', 'Rosszul szortírozott', 'Visszáru a boxból', 'Autón maradt', 'Hiány', 'Vissza'])
    await click(btn('Törölt csomag'))
    expect(submitted[0].values).toMatchObject({ field: 'cancelled' })
    expect(onPatch).toHaveBeenLastCalledWith({ cancelled: 1 })
    expect(camButtons()[0]).toBe('Érvénytelen kód')
    // bezárás fotó nélkül: nincs mentés
    await click(btn('Kész'))
    expect(submitted).toHaveLength(1)
  })
})
