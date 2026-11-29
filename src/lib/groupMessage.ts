// Csoportba küldés — EGY helyen: ha később más csatorna lesz (egy szám,
// Telegram-bot), csak itt kell cserélni.
// Jelenleg: WhatsApp — a csoport-választó nyílik a KÉSZ szöveggel, a futár a
// csoportot választja és küld. (Csoporthoz a WhatsApp linkből nem enged előre
// kitöltött szöveget; a csoport-linkes + vágólapos mód a döntés szerint kikapcsolva.)
import type { Tables } from './database.types'
import { baseMime, mediaExt } from './media'
import { TEST_MODE, testLog } from './testMode'
import { isPhone } from './device'

export { isPhone }

export type GroupWorkspace = Pick<Tables<'workspaces'>, 'arrival_whatsapp_group' | 'arrival_whatsapp_group_name'>

export const waUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`
// A WhatsApp app közvetlen megnyitása (séma): a lap ugyanaz marad, nem nyílik új fül
export const whatsappSchemeUrl = (text: string) => `whatsapp://send?text=${encodeURIComponent(text)}`

// WhatsApp megnyitása a kész szöveggel — MINDIG a koppintáson belül kell hívni (mentés / feltöltés
// megvárása nélkül), különben a telefon rákérdez („megnyitja másik appban?”). Előbb az app sémája
// (a mi lapunk megmarad, visszaváltáskor az app van elöl — nem egy üres fül). Telefonon nincs
// tartalék-fül: ott a WhatsApp app van, a wa.me lap csak zavarna. Gépen, ha az app nem indult el
// (a lap látható maradt), a wa.me webes változat nyílik új fülön.
export function openWhatsApp(text: string, deps: { go?: (url: string) => void; open?: (url: string) => void; isHidden?: () => boolean; delayMs?: number; watch?: (onLeave: () => void) => () => void; phone?: boolean } = {}): void {
  // Gépi tesztmód (csak localhoston): a WhatsApp nem nyílik meg — a tesztpanel megmutatja, mi ment volna a csoportba
  if (import.meta.env.DEV && TEST_MODE && !deps.go) { testLog('whatsapp', 'Ez menne a WhatsApp-csoportba', text); return }
  const go = deps.go ?? ((url) => { window.location.href = url })
  if (deps.phone ?? isPhone()) { go(whatsappSchemeUrl(text)); return }
  const open = deps.open ?? ((url) => { window.open(url, '_blank', 'noopener') })
  const isHidden = deps.isHidden ?? (() => document.hidden)
  // Ha a WhatsApp elindult, a lap háttérbe kerül — de ez telefonon néha csak a 2,5 mp-es
  // várakozás UTÁN látszik, és akkor feleslegesen nyílt egy wa.me fül is. Ezért a lap
  // elhagyását (háttérbe kerülés, fókuszvesztés) azonnal figyeljük, és akkor nincs fül.
  let left = false
  const watch = deps.watch ?? ((onLeave) => {
    const h = () => { if (document.hidden) onLeave() }
    document.addEventListener('visibilitychange', h)
    window.addEventListener('pagehide', onLeave)
    window.addEventListener('blur', onLeave)
    return () => { document.removeEventListener('visibilitychange', h); window.removeEventListener('pagehide', onLeave); window.removeEventListener('blur', onLeave) }
  })
  const stop = watch(() => { left = true })
  go(whatsappSchemeUrl(text))
  setTimeout(() => { stop(); if (!left && !isHidden()) open(waUrl(text)) }, deps.delayMs ?? 4000)
}

export function groupTarget(_ws: GroupWorkspace | null | undefined, text: string): { url: string; viaClipboard: boolean; groupName: string | null } {
  return { url: waUrl(text), viaClipboard: false, groupName: null }
}

// Vágólapra másolás a koppintás pillanatában (csak felhasználói érintésre működik)
export function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => false)
  } catch { /* alább a tartalék */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy'); ta.remove()
    return Promise.resolve(ok)
  } catch { return Promise.resolve(false) }
}

// Fotó + szöveg megosztása a telefon megosztás-menüjén át (WhatsApp → csoport).
// Csak a telefon natív megosztója tud képet átadni a WhatsAppnak.
export function canShareFiles(): boolean {
  try {
    const f = new File([new Blob(['x'])], 'x.jpg', { type: 'image/jpeg' })
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] })
  } catch { return false }
}
export async function sharePhotos(blobs: Blob[], text: string, baseName: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (import.meta.env.DEV && TEST_MODE && blobs.length > 0) { testLog('share', `Ez menne a WhatsApp-csoportba (${blobs.length} fotóval)`, text); return 'shared' }
  if (!canShareFiles() || blobs.length === 0) return 'unsupported'
  const files = blobs.map((b, i) => new File([b], `${baseName}-${i + 1}.${mediaExt(b.type)}`, { type: baseMime(b.type) || 'image/jpeg' }))
  try {
    // szöveg nélkül (csak képek): a WhatsApp a szöveget az utolsó képhez köti és külön buborékba teszi — szöveg nélkül az album egyben marad
    await navigator.share(text ? { files, text } : { files })
    return 'shared'
  } catch (e) {
    return e instanceof Error && e.name === 'AbortError' ? 'cancelled' : 'unsupported'
  }
}

// Jelzés küldése a telefon megosztás-menüjén át, a kész szöveggel és (ha vannak) a képekkel.
// Ez azért jobb a WhatsApp közvetlen megnyitásánál, mert a WhatsAppban elküldve a telefon MAGÁTÓL visszalép az appba
// (közvetlen megnyitásnál a futárnak kell visszaváltania), és képet is csak így lehet átadni.
// MINDIG a koppintáson belül kell hívni. Ha a készülék nem tud megosztani, a WhatsApp közvetlenül nyílik a szöveggel.
// Visszaadja, hogyan ment: 'shared' (megosztás-menü), 'cancelled' (a futár bezárta), 'direct' (közvetlen megnyitás).
export async function shareToGroup(blobs: Blob[], text: string, baseName = 'jelzes', deps: { nav?: Pick<Navigator, 'share' | 'canShare'>; direct?: (text: string) => void; photos?: typeof sharePhotos; phone?: boolean } = {}): Promise<'shared' | 'cancelled' | 'direct'> {
  const direct = deps.direct ?? openWhatsApp
  if (blobs.length > 0) {
    const res = await (deps.photos ?? sharePhotos)(blobs, text, baseName)
    if (res !== 'unsupported') return res
    direct(text)
    return 'direct'
  }
  // csak szöveg
  if (import.meta.env.DEV && TEST_MODE && !deps.nav) { testLog('whatsapp', 'Ez menne a WhatsApp-csoportba', text); return 'shared' }
  const nav = deps.nav ?? (typeof navigator !== 'undefined' ? navigator : undefined)
  // a megosztás-menü csak telefonon: gépen abban nincs WhatsApp, ott a közvetlen megnyitás (app vagy web) a jó
  if ((deps.phone ?? isPhone()) && nav && typeof nav.share === 'function') {
    try { await nav.share({ text }); return 'shared' } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled'
    }
  }
  direct(text)
  return 'direct'
}

const dt = (d: Date) =>
  `${d.toLocaleDateString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit' })} ${d.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}`

export type StatusKind = 'set_off' | 'arrived' | 'departed' | 'done' | 'settled' | 'issue'
export const STATUS_META: Record<StatusKind, { label: string; title: string; icon: 'map-pin' | 'navigation' | 'flag' | 'check-circle' | 'alert-triangle'; color: string }> = {
  // Otthonról elindult a munkába — becsekkolás előtt, a vezetők pusht kapnak (nem WhatsApp-jelzés)
  set_off: { label: 'Elindultam', title: 'Elindultam a munkába', icon: 'navigation', color: 'var(--primary)' },
  arrived: { label: 'Megérkeztem', title: 'Megérkeztem a raktárba', icon: 'map-pin', color: 'var(--success)' },
  departed: { label: 'Kiindultam', title: 'Kiindultam', icon: 'navigation', color: 'var(--primary)' },
  done: { label: 'Járat kész', title: 'Járat kész', icon: 'flag', color: 'var(--success)' },
  settled: { label: 'Elszámoltam', title: 'Elszámoltam (visszáruk leadva)', icon: 'check-circle', color: 'var(--success)' },
  issue: { label: 'Hiba', title: 'Hiba', icon: 'alert-triangle', color: 'var(--danger)' },
}

// A csoportba menő szöveg: mi · mikor · ki (· járat) (· megjegyzés)
// Rendszám NEM megy a csoportba — a kiosztott járat kódja igen, ha van.
export function statusText(kind: StatusKind, at: Date, name: string, route?: string | null, note?: string | null): string {
  const who = route ? `${name} (${route} járat)` : name
  const base = `${STATUS_META[kind].title} – ${dt(at)} – ${who}`
  return note?.trim() ? `${base}: ${note.trim()}` : base
}
