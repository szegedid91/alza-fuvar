// Felirat-sáv a megosztott kép tetejére (pl. „ÉRVÉNYTELEN KÓD · AB1234”): a WhatsApp-csoportban egy megosztásban
// több kép megy egyetlen szöveggel, ezért a képre kerül rá, hogy melyik eltéréshez tartozik.
// A sáv a kép FÖLÉ kerül (a vászon magasabb lesz), a képből semmit nem takar ki. Csak a megosztott példány kap
// feliratot — az appban tárolt eredeti kép változatlan marad.
// Ha a böngésző nem tudja (vagy bármi hiba van), null jön vissza, és a felirat nélküli kép megy.
export async function stampPhoto(blob: Blob, title: string, sub?: string | null): Promise<Blob | null> {
  try {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
    const img = await createImageBitmap(blob)
    const w = img.width
    const h = img.height
    if (!w || !h) return null
    const bar = Math.max(64, Math.round(Math.min(w, h) * 0.11))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h + bar
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(0, 0, w, bar)
    ctx.drawImage(img, 0, bar)
    img.close?.()
    // Egy sor KÖZÉPRE igazítva: „ÉRVÉNYTELEN KÓD · AB1234”. Középen azért, mert a csevegő az album kis csempéin
    // a kép szélét levághatja — a közepe megmarad. A betű akkora, amekkora a szélességbe kifér.
    const pad = Math.round(bar * 0.3)
    const text = `${title.toLocaleUpperCase('hu-HU')}${sub ? ` · ${sub}` : ''}`
    const font = (px: number) => `800 ${px}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
    let px = Math.round(bar * 0.56)
    ctx.font = font(px)
    const room = Math.max(40, w - 2 * pad)
    const width = ctx.measureText(text).width
    if (width > room) { px = Math.max(12, Math.floor(px * (room / width))); ctx.font = font(px) }
    ctx.fillStyle = '#111827'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(text, w / 2, bar / 2)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88))
  } catch {
    return null
  }
}
