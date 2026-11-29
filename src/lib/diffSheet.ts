import { bumpFieldShots, fieldBlob, type DiffGroup } from './stopFieldPhotos'

// Összefűzött eltérés-kép a csoportba: egy eltérés-fajta fotói EGY képpé rakva (fejléc és felirat nélkül).
// A csoportban a futárok esetenként egy buborékot küldenek: kép(ek) + alatta rövid szöveg (box neve + fajta).
// Az appból megosztva a WhatsApp a szöveget csak EGY képhez köti — ezért egy fajta = egy kép + a szöveg: így a fotók
// és a szöveg egy buborék, nem tud szétszakadni, és más üzenete sem ékelődhet közé. A szöveg valódi WhatsApp-szöveg
// (nem a képre írt felirat), ezért semmi nem takarja ki. Az appban tárolt eredeti képek változatlanok.
//
// Hány fotónál mi megy:
//   1 fotó      — a kép, ahogy van
//   2–3 fotó    — egy összefűzött kép (egy buborék a szöveggel, a fotók még elég nagyok)
//   4 vagy több — a fotók KÜLÖN mennek: a WhatsApp albumba rakja őket, mindegyik teljes méretben megnyitható
//                 (összefűzve már túl kicsik lennének); a szöveg ilyenkor az utolsó kép alá kerül

export const SHEET_MAX = 3 // ennyi fotó kerül legfeljebb egy összefűzött képre
export const ALBUM_FROM = SHEET_MAX + 1 // ennyi fotótól a képek külön mennek (albumban), nem összefűzve
const TARGET = 1920 // a kész kép hosszabb oldala
const GAP = 0.012 // a fotók közti rés a szélességhez képest

// a fotók csoportokra bontása: [a,b,c,d,e] → [[a,b,c],[d,e]]
export function chunk<T>(list: T[], size = SHEET_MAX): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

// n fotó sorokra bontása úgy, hogy egy sorban 1 vagy 2 fotó áll (a sorrend megmarad): 3 → [1,1,1], [1,2], [2,1]
function rowSplits(n: number): number[][] {
  if (n === 0) return [[]]
  const out: number[][] = []
  for (const k of [1, 2]) if (k <= n) for (const rest of rowSplits(n - k)) out.push([k, ...rest])
  return out
}

export interface SheetPlan { W: number; H: number; rows: number[]; cells: { x: number; y: number; w: number; h: number }[] }

// Elrendezés: a fotók sorokba kerülnek (soronként 1 vagy 2, a sor a teljes szélességet kitölti, az arányok megmaradnak).
// Az a felosztás nyer, amelyikkel a fotók a kész képen a legnagyobbak maradnak — két álló kép egymás mellé,
// két fekvő egymás alá, négy álló 2×2-be kerül.
export function planSheet(sizes: { w: number; h: number }[], target = TARGET): SheetPlan {
  const U = 1000
  const gap = U * GAP
  let best: SheetPlan | null = null
  let bestArea = -1
  for (const rows of rowSplits(sizes.length)) {
    const cells: SheetPlan['cells'] = []
    let y = 0
    let i = 0
    for (const k of rows) {
      const row = sizes.slice(i, i + k)
      const sum = row.reduce((a, s) => a + s.w / s.h, 0)
      const h = (U - gap * (k - 1)) / sum
      let x = 0
      for (const s of row) { const w = (s.w / s.h) * h; cells.push({ x, y, w, h }); x += w + gap }
      y += h + gap
      i += k
    }
    const H = y - gap
    const s = target / Math.max(U, H)
    const area = cells.reduce((a, c) => a + c.w * c.h, 0) * s * s
    if (area > bestArea) {
      bestArea = area
      const r = (n: number) => Math.round(n * s)
      best = { W: r(U), H: r(H), rows, cells: cells.map((c) => ({ x: r(c.x), y: r(c.y), w: r(c.w), h: r(c.h) })) }
    }
  }
  return best ?? { W: 0, H: 0, rows: [], cells: [] }
}

// A kép megrajzolása (a háttérben, a fotó elkészülte / letöltése után — a küldés pillanatában már kész kell legyen).
// Ha a böngésző nem tudja, null jön vissza, és a fotók összefűzés nélkül mennek.
export async function makeDiffSheet(blobs: Blob[]): Promise<Blob | null> {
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
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9))
  } catch {
    return null
  }
}

// ---- Előkészítés és tár: a megosztást a böngésző csak a koppintáson belül engedi, ezért a képek ELŐRE elkészülnek ----
// állapot: 'pending' = készül; 'failed' = nem sikerült (a fotók külön mennek); Blob = kész
const sheets = new Map<string, { ids: string[]; state: 'pending' | 'failed' | Blob }>()
const MAX_SHEETS = 40
const keyOf = (stopId: string, field: string, ids: string[]) => [stopId, field, ids.join(',')].join('|')

// A várakozó fajták képeinek elkészítése a háttérben; ami már megvan vagy készül, azt nem kezdi újra.
// Amelyik fajtának még nem töltődött le minden fotója, az a következő körben kerül sorra.
export function prepareDiffSheets(stopId: string, groups: DiffGroup[]): void {
  for (const g of groups) {
    if (g.ids.length >= ALBUM_FROM) continue // albumban mennek, nincs mit összefűzni
    for (const ids of chunk(g.ids)) {
      const key = keyOf(stopId, g.field, ids)
      if (sheets.has(key)) continue
      const blobs = ids.map((id) => fieldBlob(id))
      if (blobs.some((b) => !b)) continue
      // egyetlen fotót nem kell összefűzni: az megy, ahogy van
      if (ids.length === 1) { sheets.set(key, { ids, state: blobs[0] as Blob }); bumpFieldShots(); continue }
      sheets.set(key, { ids, state: 'pending' })
      while (sheets.size > MAX_SHEETS) { const oldest = sheets.keys().next().value; if (oldest === undefined) break; sheets.delete(oldest) }
      void makeDiffSheet(blobs as Blob[]).then((blob) => {
        if (!sheets.has(key)) return
        sheets.set(key, { ids, state: blob ?? 'failed' })
        bumpFieldShots()
      })
    }
  }
}

// Egy fajta küldhető-e már, és mivel:
//   ready  — minden fotója letöltődött és az összefűzés befejeződött (sikerrel vagy anélkül)
//   blobs  — amit küldeni kell: az összefűzött kép, vagy (4+ fotónál) a fotók külön; null, ha még nincs meg minden
export function sheetState(stopId: string, group: DiffGroup): { ready: boolean; blobs: Blob[] | null } {
  // négy vagy több fotó: külön mennek, albumban — akkor küldhető, ha mind letöltődött
  if (group.ids.length >= ALBUM_FROM) {
    const raw = group.ids.map((id) => fieldBlob(id))
    const ready = raw.every((b) => !!b)
    return { ready, blobs: ready ? (raw as Blob[]) : null }
  }
  const out: Blob[] = []
  let ready = true
  let allOk = true
  for (const ids of chunk(group.ids)) {
    const hit = sheets.get(keyOf(stopId, group.field, ids))
    if (!hit || hit.state === 'pending') { ready = false; allOk = false; continue }
    if (hit.state === 'failed') { allOk = false; continue }
    out.push(hit.state)
  }
  return { ready, blobs: allOk ? out : null }
}

// az elküldött (vagy törölt) fotók képei kikerülnek a tárból
export function dropSheets(ids: string[]): void {
  const gone = new Set(ids)
  for (const [key, v] of sheets) if (v.ids.some((id) => gone.has(id))) sheets.delete(key)
}
