import { describe, expect, it, vi } from 'vitest'
import { isPhone, openWhatsApp, shareToGroup, waUrl, whatsappSchemeUrl } from './groupMessage'

describe('WhatsApp megnyitása', () => {
  it('a séma és a webes link ugyanazt a szöveget viszi', () => {
    expect(whatsappSchemeUrl('Járat kész – 10:00 – Elek')).toBe('whatsapp://send?text=J%C3%A1rat%20k%C3%A9sz%20%E2%80%93%2010%3A00%20%E2%80%93%20Elek')
    expect(waUrl('a b')).toBe('https://wa.me/?text=a%20b')
  })
  it('előbb az app sémája ugyanazon a lapon; ha az app elindult (a lap eltűnt), nincs új fül', async () => {
    vi.useFakeTimers()
    const go = vi.fn(); const open = vi.fn()
    openWhatsApp('szia', { go, open, phone: false, isHidden: () => true, delayMs: 100, watch: () => () => undefined })
    expect(go).toHaveBeenCalledWith('whatsapp://send?text=szia')
    vi.advanceTimersByTime(200)
    expect(open).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('ha az app nem indult el (a lap látható maradt), a wa.me nyílik új fülön', () => {
    vi.useFakeTimers()
    const go = vi.fn(); const open = vi.fn()
    openWhatsApp('szia', { go, open, phone: false, isHidden: () => false, delayMs: 100, watch: () => () => undefined })
    vi.advanceTimersByTime(200)
    expect(open).toHaveBeenCalledWith('https://wa.me/?text=szia')
    vi.useRealTimers()
  })
  it('ha a lap közben háttérbe került (az app elindult), akkor sem nyílik fül, ha a várakozás végén már megint látszik', () => {
    vi.useFakeTimers()
    const go = vi.fn(); const open = vi.fn()
    let leave: (() => void) | null = null
    const stop = vi.fn()
    openWhatsApp('szia', { go, open, phone: false, isHidden: () => false, delayMs: 100, watch: (onLeave) => { leave = onLeave; return stop } })
    leave!()
    vi.advanceTimersByTime(200)
    expect(open).not.toHaveBeenCalled()
    expect(stop).toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('telefonon csak az app nyílik — tartalék-fül akkor sem, ha a lap látható marad', () => {
    vi.useFakeTimers()
    const go = vi.fn(); const open = vi.fn()
    openWhatsApp('szia', { go, open, phone: true, isHidden: () => false, delayMs: 100, watch: () => () => undefined })
    expect(go).toHaveBeenCalledWith('whatsapp://send?text=szia')
    vi.advanceTimersByTime(5000)
    expect(open).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('telefon felismerése', () => {
    expect(isPhone('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130 Mobile', 5)).toBe(true)
    expect(isPhone('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari', 5)).toBe(true)
    expect(isPhone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5)).toBe(true) // iPad „asztali” módban
    expect(isPhone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130', 0)).toBe(false)
    expect(isPhone('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130', 0)).toBe(false)
  })
})

describe('shareToGroup — jelzés a megosztás-menün át (küldés után a telefon visszalép az appba)', () => {
  const img = new Blob(['x'], { type: 'image/jpeg' })
  it('képekkel a megosztás-menü megy; ha a készülék nem tud képet átadni, a WhatsApp közvetlenül nyílik a szöveggel', async () => {
    const direct = vi.fn()
    const photos = vi.fn(async () => 'shared' as const)
    expect(await shareToGroup([img, img], 'Elszámoltam', 'elszamolas', { direct, photos })).toBe('shared')
    expect(photos).toHaveBeenCalledWith([img, img], 'Elszámoltam', 'elszamolas')
    expect(direct).not.toHaveBeenCalled()
    expect(await shareToGroup([img], 'Elszámoltam', 'elszamolas', { direct, photos: async () => 'unsupported' })).toBe('direct')
    expect(direct).toHaveBeenCalledWith('Elszámoltam')
    // ha a futár bezárja a megosztás-menüt, nem nyílik helyette semmi
    direct.mockClear()
    expect(await shareToGroup([img], 'Elszámoltam', 'elszamolas', { direct, photos: async () => 'cancelled' })).toBe('cancelled')
    expect(direct).not.toHaveBeenCalled()
  })
  it('kép nélkül a szöveg megy a megosztás-menün át; ha az nincs, a WhatsApp közvetlenül nyílik', async () => {
    const direct = vi.fn()
    const share = vi.fn(async () => undefined)
    expect(await shareToGroup([], 'Elszámoltam', 'x', { direct, phone: true, nav: { share, canShare: () => true } })).toBe('shared')
    expect(share).toHaveBeenCalledWith({ text: 'Elszámoltam' })
    expect(direct).not.toHaveBeenCalled()
    // megszakítás: nem nyílik helyette semmi
    const abort = Object.assign(new Error('megszakítva'), { name: 'AbortError' })
    expect(await shareToGroup([], 'Elszámoltam', 'x', { direct, phone: true, nav: { share: async () => { throw abort }, canShare: () => true } })).toBe('cancelled')
    expect(direct).not.toHaveBeenCalled()
    // a megosztás nem megy (régi böngésző / hiba): közvetlen megnyitás
    expect(await shareToGroup([], 'Elszámoltam', 'x', { direct, phone: true, nav: { share: async () => { throw new Error('nem megy') }, canShare: () => false } })).toBe('direct')
    expect(await shareToGroup([], 'Elszámoltam', 'x', { direct, phone: true, nav: {} as never })).toBe('direct')
    // gépen (nem telefonon) a megosztás-menü helyett mindig a közvetlen megnyitás megy
    const deskShare = vi.fn(async () => undefined)
    expect(await shareToGroup([], 'Megérkeztem', 'x', { direct, phone: false, nav: { share: deskShare, canShare: () => true } })).toBe('direct')
    expect(deskShare).not.toHaveBeenCalled()
    expect(direct).toHaveBeenCalledTimes(3)
  })
})
