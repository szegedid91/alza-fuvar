// Elválasztó kártya az eltérés-fotók albumába. A box üzenete (a szöveg a kijelzőfotóval) külön megy elöl; utána az
// eltérés-fotók EGY megosztásban, szöveg nélkül — így a WhatsApp egy albumba (egy buborékba) rakja őket. A fajtákat az
// albumon belül nagy betűs kártyák jelölik („ÉRVÉNYTELEN KÓD — a következő 2 kép”), utánuk jönnek a fajta képei.
// A kártya négyzetes és a szöveg középen van: az album kis csempéin és megnyitva is olvasható. A képek változatlanok.
//
// SZINKRON készül (toDataURL): a megosztást a böngésző csak a koppintáson belül engedi, várakozni nem lehet.
// Ha a böngésző nem tud rajzolni, null jön vissza, és a képek kártya nélkül mennek.

const SIZE = 1080

// szavanként tördel úgy, hogy egy sor se legyen szélesebb a megadottnál
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word
    if (cur && ctx.measureText(next).width > maxWidth) { lines.push(cur); cur = word } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

export function makeGroupCard(title: string, count: number, boxCode?: string | null): Blob | null {
  try {
    if (typeof document === 'undefined') return null
    // a tesztkörnyezet (jsdom) nem tud rajzolni — ott kártya nélkül megy
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null
    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const font = (px: number, weight = 800) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.fillStyle = '#111827'
    ctx.fillRect(0, 0, SIZE, 28)
    ctx.fillRect(0, SIZE - 28, SIZE, 28)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    // a fajta neve: a legnagyobb betű, amivel legfeljebb 3 sorban kifér
    const text = title.toLocaleUpperCase('hu-HU')
    const maxW = SIZE - 160
    let px = 150
    let lines: string[] = [text]
    for (; px >= 64; px -= 6) {
      ctx.font = font(px)
      lines = wrap(ctx, text, maxW)
      if (lines.length <= 3 && lines.every((l) => ctx.measureText(l).width <= maxW)) break
    }
    ctx.font = font(px)
    const lh = Math.round(px * 1.12)
    const blockH = lines.length * lh
    const top = SIZE * 0.5 - blockH / 2
    lines.forEach((l, i) => ctx.fillText(l, SIZE / 2, top + lh * i + lh / 2))

    // alatta: hány kép tartozik hozzá
    ctx.font = font(72, 700)
    ctx.fillText(count === 1 ? 'a következő kép' : `a következő ${count} kép`, SIZE / 2, top + blockH + 90)
    // a box kódja FELÜL: a csevegő az album csempéinek jobb alsó sarkára írja az időt, alul kitakarná
    if (boxCode) {
      ctx.font = font(64, 800)
      ctx.fillText(boxCode, SIZE / 2, 130)
    }

    const [head, b64] = canvas.toDataURL('image/jpeg', 0.9).split(',')
    if (!b64 || !head.includes('image/jpeg')) return null
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: 'image/jpeg' })
  } catch {
    return null
  }
}
