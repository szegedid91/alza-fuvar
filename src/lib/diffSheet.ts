import { fieldBlob, fieldMsg, type DiffGroup } from './stopFieldPhotos'

// Összefűzött eltérés-kép a csoportba: egy képen FEJLÉC (fajta, box kódja, futár neve) és alatta legfeljebb KÉT fotó.
// A WhatsApp a képeket egyenként küldi, két kép közé beférhet más üzenete — külön kártyával a felirat így elválhatna
// a fotóktól. Összefűzve a felirat és a fotó egy kép: nem tud szétszakadni, és magában is beazonosítható.
// Két fotónál több azért nem kerül egy képre, mert a WhatsApp kb. 1600 képpontra kicsinyít, és olvashatatlan lenne.
// Az appban tárolt eredeti képek változatlanok.

export const SHEET_MAX = 2 // ennyi fotó egy összefűzött képen
const TARGET = 1920 // a kész kép hosszabb oldala
const GAP = 0.012 // a fotók közti rés a szélességhez képest
const HEAD = 0.11 // a fejléc magassága a szélességhez képest

// egy fajta képei kettesével: [a,b,c,d,e] → [[a,b],[c,d],[e]]
export function chunkPairs<T>(list: T[], size = SHEET_MAX): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

// „3–4. kép, összesen 5” — hányadik képek vannak ezen a lapon; ha minden egy lapon van: „2 kép”
export function partLabel(from: number, count: number, total: number): string {
  if (count >= total) return total === 1 ? '1 kép' : `${total} kép`
  return count === 1 ? `${from}. kép, összesen ${total}` : `${from}–${from + count - 1}. kép, összesen ${total}`
}

export interface SheetPlan { W: number; H: number; head: number; cells: { x: number; y: number; w: number; h: number }[]; layout: 'single' | 'row' | 'column' }

// Elrendezés: két fotó vagy EGYMÁS MELLÉ kerül (egyforma magasra), vagy EGYMÁS ALÁ (egyforma szélesre) — az nyer,
// amelyikkel a fotók a kész képen nagyobbak maradnak (két álló kép egymás mellé, két fekvő egymás alá kerül).
export function planSheet(sizes: { w: number; h: number }[], target = TARGET): SheetPlan {
  const scale = (W: number, H: number, head: number, cells: SheetPlan['cells'], layout: SheetPlan['layout']): SheetPlan => {
    const s = target / Math.max(W, H)
    const r = (n: number) => Math.round(n * s)
    return { W: r(W), H: r(H), head: r(head), cells: cells.map((c) => ({ x: r(c.x), y: r(c.y), w: r(c.w), h: r(c.h) })), layout }
  }
  const area = (p: SheetPlan) => p.cells.reduce((a, c) => a + c.w * c.h, 0)
  const U = 1000
  const gap = U * GAP
  // a fejléc a szélességhez igazodik, de magas (álló) képnél sem lehet a kép magasságához képest túl keskeny
  const headFor = (bodyH: number) => Math.max(U * HEAD, bodyH * 0.085)
  const [a, b] = sizes
  if (!b) { const h1 = (U * a.h) / a.w; const head = headFor(h1); return scale(U, head + h1, head, [{ x: 0, y: head, w: U, h: h1 }], 'single') }
  // egymás mellett: közös magasság, a szélességek az arányok szerint
  const ra = a.w / a.h
  const rb = b.w / b.h
  const hh = (U - gap) / (ra + rb)
  const headR = headFor(hh)
  const row = scale(U, headR + hh, headR, [{ x: 0, y: headR, w: ra * hh, h: hh }, { x: ra * hh + gap, y: headR, w: rb * hh, h: hh }], 'row')
  // egymás alatt: közös szélesség
  const ha = U / ra
  const hb = U / rb
  const headC = headFor(ha + gap + hb)
  const column = scale(U, headC + ha + gap + hb, headC, [{ x: 0, y: headC, w: U, h: ha }, { x: 0, y: headC + ha + gap, w: U, h: hb }], 'column')
  return area(row) >= area(column) ? row : column
}

export interface SheetHead { title: string; boxCode?: string | null; courier?: string | null; part?: string | null }

// A kép megrajzolása (a háttérben, a fotó elkészülte / letöltése után — a küldés pillanatában már kész kell legyen).
// Ha a böngésző nem tudja, null jön vissza, és a fotók összefűzés nélkül mennek.
export async function makeDiffSheet(blobs: Blob[], head: SheetHead): Promise<Blob | null> {
  try {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined' || blobs.length === 0) return null
    const imgs: ImageBitmap[] = []
    for (const b of blobs) imgs.push(await createImageBitmap(b, { imageOrientation: 'from-image' }))
    const plan = planSheet(imgs.map((i) => ({ w: i.width, h: i.height })))
    const canvas = document.createElement('canvas')
    canvas.width = plan.W
    canvas.height = plan.H
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#111827'
    ctx.fillRect(0, 0, plan.W, plan.H)
    ctx.imageSmoothingQuality = 'high'
    imgs.forEach((img, i) => { const c = plan.cells[i]; ctx.drawImage(img, c.x, c.y, c.w, c.h); img.close?.() })

    // fejléc: 1. sor a fajta (balra, nagy) és a box kódja (jobbra); 2. sor a futár neve és hogy hány kép
    const H = plan.head
    const pad = Math.round(H * 0.22)
    const font = (px: number, weight = 800) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(0, 0, plan.W, H)
    ctx.fillStyle = '#111827'
    ctx.textBaseline = 'middle'
    const y1 = H * 0.36
    const y2 = H * 0.78
    let px = Math.round(H * 0.42)
    let right = plan.W - pad
    if (head.boxCode) {
      ctx.font = font(px)
      ctx.textAlign = 'right'
      ctx.fillText(head.boxCode, right, y1)
      right -= ctx.measureText(head.boxCode).width + pad
    }
    const title = head.title.toLocaleUpperCase('hu-HU')
    ctx.font = font(px)
    const room = Math.max(60, right - pad)
    const tw = ctx.measureText(title).width
    if (tw > room) { px = Math.max(14, Math.floor(px * (room / tw))); ctx.font = font(px) }
    ctx.textAlign = 'left'
    ctx.fillText(title, pad, y1)
    const small = Math.round(H * 0.25)
    ctx.font = font(small, 700)
    if (head.courier) { ctx.textAlign = 'left'; ctx.fillText(head.courier, pad, y2, plan.W * 0.6) }
    if (head.part) { ctx.textAlign = 'right'; ctx.fillText(head.part, plan.W - pad, y2) }

    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9))
  } catch {
    return null
  }
}

// ---- Előkészítés és tár: a megosztást a böngésző csak a koppintáson belül engedi, ezért a képek ELŐRE elkészülnek ----
export interface SheetMeta { boxCode?: string | null; courier?: string | null }
const sheets = new Map<string, { ids: string[]; blob: Blob | null }>() // null: készül, vagy nem sikerült
const MAX_SHEETS = 40
const keyOf = (stopId: string, field: string, ids: string[], total: number, meta: SheetMeta) => [stopId, field, ids.join(','), total, meta.boxCode ?? '', meta.courier ?? ''].join('|')

// Egy fajta lapjai (kettesével), a fejléc szövegeivel
export function sheetParts(group: DiffGroup): { ids: string[]; part: string }[] {
  let from = 1
  return chunkPairs(group.ids).map((ids) => { const part = partLabel(from, ids.length, group.ids.length); from += ids.length; return { ids, part } })
}

// A várakozó csoportok lapjainak elkészítése a háttérben; ami már megvan vagy készül, azt nem kezdi újra.
// onReady: szól, ha egy lap elkészült.
export function prepareDiffSheets(stopId: string, groups: DiffGroup[], meta: SheetMeta, onReady?: () => void): void {
  for (const g of groups) {
    for (const p of sheetParts(g)) {
      const key = keyOf(stopId, g.field, p.ids, g.ids.length, meta)
      if (sheets.has(key)) continue
      const blobs = p.ids.map((id) => fieldBlob(id))
      if (blobs.some((b) => !b)) continue // még töltődik — a következő körben sorra kerül
      sheets.set(key, { ids: p.ids, blob: null })
      while (sheets.size > MAX_SHEETS) { const oldest = sheets.keys().next().value; if (oldest === undefined) break; sheets.delete(oldest) }
      void makeDiffSheet(blobs as Blob[], { title: fieldMsg(g.field), boxCode: meta.boxCode, courier: meta.courier, part: p.part }).then((blob) => {
        if (!sheets.has(key)) return
        sheets.set(key, { ids: p.ids, blob })
        if (blob) onReady?.()
      })
    }
  }
}

// Egy fajta kész lapjai — csak akkor ad vissza bármit, ha MINDEN lapja elkészült (különben a fotók összefűzés nélkül mennek)
export function readySheets(stopId: string, group: DiffGroup, meta: SheetMeta): Blob[] | null {
  const out: Blob[] = []
  for (const p of sheetParts(group)) {
    const hit = sheets.get(keyOf(stopId, group.field, p.ids, group.ids.length, meta))
    if (!hit?.blob) return null
    out.push(hit.blob)
  }
  return out
}

// az elküldött (vagy törölt) fotók lapjai kikerülnek a tárból
export function dropSheets(ids: string[]): void {
  const gone = new Set(ids)
  for (const [key, v] of sheets) if (v.ids.some((id) => gone.has(id))) sheets.delete(key)
}
