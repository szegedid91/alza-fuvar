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
afterEach(async () => { await act(async () => root.unmount()); host.remove(); for (const id of ['f1', 'f2', 'f3', 'f4', 'masik']) forgetFieldBlob(id) })

const stop = { id: 'stop-9', box_code: 'AB1234', box_name: 'Teszt box', note: 'tele volt', placed: 12, missorted: 0, nf: 0, oversize: 2, shortage: 0, returned: 0, invalid_code: 0, do_not_place: 1, cancelled: 0, damaged: 0, left_on_car: 0 } as unknown as BoxStop

describe('StopPhotos — küldés a csoportba: elöl a szöveg, utána külön az eltérés-fotók albuma', () => {
  it('a box üzenetébe nem kerül eltérés-fotó; utána az összes eltérés-fotó EGY megosztásban megy, szöveg nélkül, fajtánként egymás után', async () => {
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
    const diffButton = () => [...host.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => t.includes('Eltérés-fotók küldése'))
    expect(diffButton()).toEqual(['Eltérés-fotók küldése (3 kép)'])

    // 1) a box üzenete megy ELŐL: itt nincs kijelzőfotó, ezért a szöveg megy — eltérés-fotó és róluk szóló sor nélkül
    let res: unknown
    await act(async () => { res = await ref.current!.share() })
    expect(res).toBe('shared')
    expect(sharePhotos).not.toHaveBeenCalled()
    const mainText = openWhatsApp.mock.calls[0][0] as string
    expect(mainText).not.toContain('Eltérés-fotók')
    expect(mainText.split('\n')[0]).toContain('3/12. box – AB1234 · Teszt box')
    expect(mainText.split('\n').pop()).toBe('Megjegyzés: tele volt')
    // az eltérés-fotók ettől még várakoznak
    expect(diffButton()).toEqual(['Eltérés-fotók küldése (3 kép)'])

    // 2) utána az eltérés-fotók albuma: EGY megosztás, fajtánként egymás után (túlméretes, utána ne helyezd be),
    //    SZÖVEG NÉLKÜL (különben a WhatsApp az utolsó képet a szöveggel külön buborékba tenné); másik megálló képe nem megy
    await act(async () => { res = await ref.current!.shareDiffs() })
    expect(res).toBe('shared')
    expect(sharePhotos).toHaveBeenCalledTimes(1)
    const [blobs, text] = sharePhotos.mock.calls[0] as [Blob[], string]
    expect(blobs).toEqual([big1, big2, nhb])
    expect(text).toBe('')
    // ami kiment, megjegyződik, és nem kínálja újra
    expect(sentDiffIds('stop-9')).toEqual(['f2', 'f3', 'f1'])
    expect(diffButton()).toEqual([])

    // 3) a küldés UTÁN készült kép újra sorra kerül
    const late = new Blob(['late'], { type: 'image/jpeg' })
    await act(async () => { rememberFieldBlob('f4', 'stop-9', 'nf', late) })
    expect(diffButton()).toEqual(['Eltérés-fotók küldése (1 kép)'])
    await act(async () => { await ref.current!.shareDiffs() })
    expect((sharePhotos.mock.calls[1] as [Blob[], string])[0]).toEqual([late])
    expect(diffButton()).toEqual([])
  })
})
