// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { BoxStop } from '../lib/boxSheet'

const sharePhotos = vi.fn((..._a: unknown[]) => Promise.resolve('shared'))
const openWhatsApp = vi.fn()

vi.mock('../lib/supabase', () => {
  const chain = (result: unknown) => {
    const p: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order', 'in', 'is']) p[m] = () => p
    p.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok)
    return p
  }
  return { supabase: { from: () => ({ select: () => chain({ data: [], error: null }), update: () => chain({ error: null }) }), functions: { invoke: vi.fn() } } }
})
vi.mock('../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentWorkspaceId: 'ws-1' }) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'u-1' } }) }))
vi.mock('../lib/photos', () => ({ uploadPhoto: vi.fn(), recordPhotoProof: vi.fn(), signedUrl: () => Promise.resolve(null) }))
vi.mock('../lib/outbox', () => ({ submitNow: vi.fn() }))
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('./PhotoThumb', () => ({ default: () => null }))
vi.mock('./CameraCapture', () => ({ default: () => null }))
vi.mock('../lib/groupMessage', () => ({ canShareFiles: () => true, sharePhotos: (...a: unknown[]) => sharePhotos(...a), openWhatsApp: (...a: unknown[]) => openWhatsApp(...a) }))

import StopPhotos, { type StopPhotosHandle } from './StopPhotos'
import { forgetFieldBlob, rememberFieldBlob, sentDiffIds } from '../lib/stopFieldPhotos'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
afterEach(async () => { await act(async () => root.unmount()); host.remove(); for (const id of ['f1', 'f2', 'f3', 'masik']) forgetFieldBlob(id) })

const stop = { id: 'stop-9', box_code: 'AB1234', box_name: 'Teszt box', note: 'tele volt', placed: 12, missorted: 0, nf: 0, oversize: 2, shortage: 0, returned: 0, invalid_code: 0, do_not_place: 1, cancelled: 0, damaged: 0, left_on_car: 0 } as unknown as BoxStop

describe('StopPhotos — eltérés-fotók a csoportba, fajtánként külön üzenetben', () => {
  it('a kijelzőfotó üzenetébe nem kerül eltérés-fotó; minden fajta külön megy, saját szöveggel, és ami kiment, megjegyződik', async () => {
    const nhb = new Blob(['nhb'], { type: 'image/jpeg' })
    const big1 = new Blob(['big1'], { type: 'image/jpeg' })
    const big2 = new Blob(['big2'], { type: 'image/jpeg' })
    // f1: mentett „ne helyezd be” kép; f2: mentett túlméretes; f3: most készült, még sorban álló túlméretes (nincs a szerveren)
    rememberFieldBlob('f1', 'stop-9', 'do_not_place', nhb)
    rememberFieldBlob('f2', 'stop-9', 'oversize', big1)
    rememberFieldBlob('f3', 'stop-9', 'oversize', big2)
    rememberFieldBlob('masik', 'stop-MAS', 'oversize', new Blob(['mas']))
    const fieldPhotos = {
      do_not_place: [{ id: 'f1', stop_id: 'stop-9', field: 'do_not_place', storage_path: 'p/f1.jpg' }],
      oversize: [{ id: 'f2', stop_id: 'stop-9', field: 'oversize', storage_path: 'p/f2.jpg' }],
    }
    host = document.createElement('div'); document.body.appendChild(host)
    root = createRoot(host)
    const ref = createRef<StopPhotosHandle>()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await act(async () => {
      root.render(<QueryClientProvider client={qc}><StopPhotos ref={ref} stop={stop} boxLabel="AB1234 · Teszt box" courierName="Teszt Elek" seqLabel="3/12" onPatch={() => undefined} fieldPhotos={fieldPhotos} /></QueryClientProvider>)
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    // az áttekintő (nem kitöltő) nézetben fajtánként egy küldés gomb van, a számlálók sorrendjében
    const diffButtons = () => [...host.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => t.includes('kép küldése'))
    expect(diffButtons()).toEqual(['Túlméretes, nem fér be: 2 kép küldése', 'Ne helyezd be: 1 kép küldése'])

    // 1) a kijelzőfotó üzenete: fotó nincs hozzá, ezért a szöveg megy — eltérés-fotó és külön sor nélkül
    let res: unknown
    await act(async () => { res = await ref.current!.share() })
    expect(res).toBe('shared')
    expect(sharePhotos).not.toHaveBeenCalled()
    const mainText = openWhatsApp.mock.calls[0][0] as string
    expect(mainText).not.toContain('Eltérés-fotók')
    expect(mainText.split('\n').pop()).toBe('Megjegyzés: tele volt')

    // 2) a túlméretes képek külön üzenetben (a mentett és a sorban álló is), saját szöveggel
    await act(async () => { res = await ref.current!.shareDiff('oversize', ['f2', 'f3']) })
    expect(res).toBe('shared')
    const [blobs1, text1] = sharePhotos.mock.calls[0] as [Blob[], string]
    expect(blobs1).toEqual([big1, big2])
    expect(text1).toBe('3/12. box – AB1234 · Teszt box – Teszt Elek\nTúlméretes, nem fér be: 2 db – 2 kép')
    expect(sentDiffIds('stop-9')).toEqual(['f2', 'f3'])
    // ami kiment, annak a gombja eltűnik; a következő fajta marad
    expect(diffButtons()).toEqual(['Ne helyezd be: 1 kép küldése'])

    // 3) a „ne helyezd be” kép a saját üzenetében
    await act(async () => { await ref.current!.shareDiff('do_not_place', ['f1']) })
    const [blobs2, text2] = sharePhotos.mock.calls[1] as [Blob[], string]
    expect(blobs2).toEqual([nhb])
    expect(text2).toBe('3/12. box – AB1234 · Teszt box – Teszt Elek\nNe helyezd be: 1 db – 1 kép')
    expect(diffButtons()).toEqual([])
  })
})
