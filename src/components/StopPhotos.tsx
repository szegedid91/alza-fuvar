import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useAuth } from '../context/AuthContext'
import { cleanUnmapped, unmappedKey } from '../lib/boxUnmapped'
import { signedUrl } from '../lib/photos'
import { submitNow } from '../lib/outbox'
import { itemLines, type StopItemLike } from '../lib/boxItems'
import { sharePhotos, canShareFiles, openWhatsApp } from '../lib/groupMessage'
import { STOP_FIELDS, stopMessageLines, type BoxStop, type StopNumKey } from '../lib/boxSheet'
import { toast } from '../lib/toast'
import { MAX_STOP_PHOTOS, aiPhotoPaths, photoLabel } from '../lib/stopPhotos'
import { countFieldPhotos, fieldBlob, fieldMsg, hasFieldBlob, markDiffSent, rememberFieldBlob, resetDiffSent, withGroupCards, type FieldPhoto } from '../lib/stopFieldPhotos'
import { makeGroupCard } from '../lib/groupCard'
import { dropSheets, prepareDiffSheets, readySheets } from '../lib/diffSheet'
import { useDiffSendQueue } from '../hooks/useDiffSendQueue'
import PhotoSlot, { type CapturedPhoto } from './PhotoSlot'
import CameraCapture from './CameraCapture'
import PhotoThumb from './PhotoThumb'
import Icon from './Icon'
import { errMsg } from '../lib/errors'

type Shot = CapturedPhoto & { path?: string }
type SavedPhoto = { id: string; storage_path: string | null; ai_result: unknown; sent_at: string | null; created_at: string }
type AiResult = Partial<Record<StopNumKey, number | null>> & { codes?: string[]; screen?: string | null; confidence?: number | null; note?: string | null; unmapped?: string[] }

// A box kijelzőjének fotói az appban: a kép az adatbázisba kerül, az AI kiolvassa a
// számokat (előtölti a mezőket — a futár ellenőrzi), és ugyanaz a kép egy koppintással
// a WhatsApp-csoportba megy a kész szöveggel.
export type ShareResult = 'shared' | 'cancelled' | 'unsupported'
// share: a box üzenete — ELŐL a szöveg a kijelzőfotóval (külön üzenet);
// shareDiffs: utána az eltérés-fotók egy albumban, fajtánként elválasztó kártyával, szöveg nélkül
export interface StopPhotosHandle { share: () => Promise<ShareResult>; shareDiffs: () => Promise<ShareResult> }

// fill: a futár a box előtt áll — a fotó után a kiolvasás magától indul, a „Küldés a csoportba” a képernyő
// fő gombja (a szülő hívja a share()-t), itt nincs külön gombsor és hosszú magyarázat.
const StopPhotos = forwardRef<StopPhotosHandle, {
  stop: BoxStop; boxLabel: string; boxAddress?: string | null; courierName: string; onPatch: (patch: Partial<BoxStop>) => void
  // csomagszintű eltérések (a csoportüzenetbe soronként) és a box sorszáma a járaton (n/of)
  items?: StopItemLike[]; seqLabel?: string | null
  // az eltérés-számlálók mellé készített képek: a box üzenete UTÁN, külön albumban mennek a csoportba, fajtánként elválasztó kártyával
  fieldPhotos?: Record<string, FieldPhoto[]>
  fill?: boolean; onSent?: () => void
  // readOnly: a lezárt napon csak a mentett fotók látszanak — új fotó, kiolvasás és küldés nincs
  readOnly?: boolean
}>(function StopPhotos({ stop, boxLabel, boxAddress, courierName, onPatch, items = [], seqLabel = null, fieldPhotos, fill = false, onSent, readOnly = false }, ref) {
  const { currentWorkspaceId } = useWorkspace()
  const { profile } = useAuth()
  const qc = useQueryClient()
  // a most készített fotók; új fotónál a kamera EGY koppintásra nyílik (nincs üres hely, amire újra rá kell nyomni)
  const [photos, setPhotos] = useState<Shot[]>([])
  const [camOpen, setCamOpen] = useState(false)
  const [ai, setAi] = useState<AiResult | null>(null)
  const taken = photos
  const shareOk = canShareFiles()

  // A korábban feltöltött képek blobjai a WhatsApp-megosztáshoz (előre letöltve — a megosztást
  // csak koppintásra engedi a böngésző, letöltésre várni már nem lehet)
  const [savedBlobs, setSavedBlobs] = useState<Record<string, Blob>>({})
  const { data: saved } = useQuery({
    queryKey: ['stop-photos', stop.id],
    queryFn: async (): Promise<SavedPhoto[]> => {
      const { data, error } = await supabase.from('box_sheet_stop_photos').select('id, storage_path, ai_result, sent_at, created_at').eq('stop_id', stop.id).order('created_at')
      if (error) throw error
      return (data ?? []) as SavedPhoto[]
    },
    // induló érték: nincs kép (azonnal elavult, kapcsolatnál frissül) — térerő nélkül se „töltsön” a képernyő
    initialData: [] as SavedPhoto[], initialDataUpdatedAt: 0,
  })

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (readOnly) return // megtekintésnél nincs megosztás — a teljes képek nem kellenek
      for (const sp of saved ?? []) {
        if (!sp.storage_path || savedBlobs[sp.storage_path]) continue
        // amit most fotóztunk és töltöttünk fel, az a memóriában van — nem töltjük le újra a szerverről
        if (photos.some((p) => p.path === sp.storage_path)) continue
        try {
          const url = await signedUrl(sp.storage_path, 600)
          if (!url) continue
          const r = await fetch(url)
          if (r.ok && !cancelled) { const b = await r.blob(); setSavedBlobs((prev) => ({ ...prev, [sp.storage_path!]: b })) }
        } catch { /* egy hiányzó kép ne akassza meg a többit */ }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved])
  const savedPaths = (saved ?? []).map((sp) => sp.storage_path).filter((x): x is string => !!x)

  // Az eltérés-fotók blobjai is előre: ami ebben a menetben készült, az a memóriában van; a korábbit letöltjük
  const fieldKey = Object.values(fieldPhotos ?? {}).flat().map((p) => p.id).join(',')
  useEffect(() => {
    if (readOnly) return
    let cancelled = false
    void (async () => {
      for (const [field, list] of Object.entries(fieldPhotos ?? {})) {
        for (const p of list) {
          if (!p.storage_path || hasFieldBlob(p.id)) continue
          try {
            const url = await signedUrl(p.storage_path, 600)
            if (!url) continue
            const r = await fetch(url)
            if (r.ok && !cancelled) rememberFieldBlob(p.id, stop.id, field, await r.blob())
          } catch { /* egy hiányzó kép ne akassza meg a többit */ }
        }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldKey, readOnly])
  const hasAny = taken.length > 0 || savedPaths.length > 0

  // 1) feltöltés + AI-kiolvasás (a frissen készített és a korábban feltöltött képekből együtt)
  const read = useMutation({
    mutationFn: async () => {
      if (!currentWorkspaceId || !hasAny) return null
      // csak a még fel nem töltött fotók mennek fel (újbóli kiolvasásnál nem duplázódnak);
      // a feltöltés a helyi soron át megy: gyenge netnél sorba áll, és kapcsolatnál felmegy
      const fresh: string[] = []
      let queued = false
      for (const p of photos) {
        if (p.path) { fresh.push(p.path); continue }
        const id = crypto.randomUUID()
        const folder = `boxsheet/${stop.id}`
        const path = `${currentWorkspaceId}/${folder}/${id}.jpg`
        const r = await submitNow({
          id, table: 'box_sheet_stop_photos', op: 'insert', label: `Box-fotó (${stop.box_code ?? boxLabel})`,
          values: { id, workspace_id: currentWorkspaceId, stop_id: stop.id, storage_path: null },
          photo: { workspaceId: currentWorkspaceId, folder, id, column: 'storage_path', blob: p.blob },
        })
        // helyben jelöljük feltöltöttnek (közben készülhetett újabb fotó — azt nem írjuk felül)
        setPhotos((prev) => prev.map((x) => (x === p ? { ...x, path } : x)))
        if (r.queued) queued = true; else fresh.push(path)
      }
      if (queued) return 'queued' as const
      // a kiolvasó a legfrissebb képeket kapja (a korábban feltöltöttek elöl, a mostaniak a végén)
      const paths = aiPhotoPaths(fresh, savedPaths)
      const { data, error } = await supabase.functions.invoke('read-box-photo', { body: { paths, box: stop.box_code ?? boxLabel } })
      if (error) {
        // a függvény hibaüzenete a válasz törzsében van
        let msg = error.message
        try { const ctx = (error as { context?: Response }).context; if (ctx) { const j = await ctx.json(); if (j?.error) msg = j.error } } catch { /* marad az általános üzenet */ }
        throw new Error(msg)
      }
      const result = (data as { result?: AiResult } | null)?.result ?? null
      if (result) {
        // a kiolvasás eredményének mentése a háttérben megy — a futár ne erre várjon a számokkal
        void supabase.from('box_sheet_stop_photos').update({ ai_result: result as never }).in('storage_path', paths).then(({ error: e }) => { if (e) console.warn('ai_result', e.message) })
        // előtöltés: csak ami kiolvasható volt
        const patch: Partial<BoxStop> = {}
        for (const f of STOP_FIELDS) { const v = result[f.key]; if (typeof v === 'number') (patch as Record<string, number>)[f.key] = v }
        // a kijelző egyik mezőhöz sem tartozó üzenetei CSAK az admin naplójába kerülnek — a megjegyzést a kiolvasó
        // nem tölti ki, azt a futár írja, ha akarja
        const unmapped = cleanUnmapped(result.unmapped)
        result.unmapped = unmapped
        if (unmapped.length) {
          // az admin naplója a háttérben (a hiánya ne akassza meg és ne lassítsa a kiolvasást)
          void Promise.resolve(supabase.from('box_unmapped_messages').insert(unmapped.map((t) => ({
            workspace_id: currentWorkspaceId, stop_id: stop.id, box_code: stop.box_code ?? null, text: t, text_key: unmappedKey(t), created_by: profile?.id ?? null,
          })))).then(({ error: logErr }) => { if (logErr) console.warn('unmapped log', logErr.message) })
        }
        if (Object.keys(patch).length) onPatch(patch)
      }
      return result
    },
    onSuccess: (r) => {
      if (r === 'queued') { toast.info('Nincs net — a fotó sorba állt, kapcsolatnál felmegy. A kiolvasást akkor indítsd újra; a számokat addig írd be kézzel.'); return }
      setAi(r); void qc.invalidateQueries({ queryKey: ['stop-photos', stop.id] })
      const got = r ? STOP_FIELDS.some((f) => typeof r[f.key] === 'number') : false
      if (got) toast.success('Kiolvasva — ellenőrizd a számokat, és javítsd, ha kell.')
      else toast.info('A képről nem sikerült számot kiolvasni — írd be kézzel, vagy fotózd újra közelebbről, élesen.')
    },
    onError: (e) => toast.error('Kiolvasás nem sikerült: ' + (errMsg(e, 'ismeretlen hiba'))),
  })

  // A még el nem küldött eltérés-fotók fajtánként, a küldés sorrendjében
  const diffQueue = useDiffSendQueue(stop.id, fieldPhotos)
  const pendingDiffIds = diffQueue.flatMap((g) => g.ids)
  // Az összefűzött képek (fejléc + legfeljebb két fotó) ELŐRE elkészülnek a háttérben: a megosztást a böngésző csak a
  // koppintáson belül engedi, akkor már nem lehet rajzolásra várni. Újra nekifut, ha új kép készül vagy letöltődik.
  const sheetMeta = { boxCode: stop.box_code, courier: courierName }
  const [, setSheetTick] = useState(0)
  const sheetSig = diffQueue.map((g) => `${g.field}:${g.ids.map((id) => (hasFieldBlob(id) ? id : `${id}?`)).join(',')}`).join('|')
  useEffect(() => {
    if (readOnly || !sheetSig) return
    prepareDiffSheets(stop.id, diffQueue, sheetMeta, () => setSheetTick((n) => n + 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetSig, readOnly, stop.box_code, courierName])
  // Ami most küldhető. Fajtánként: ha az összefűzött képei elkészültek, AZOK mennek (a felirat a fotóval egy kép, nem
  // tud elválni tőle). Ha még nem (vagy a böngésző nem tud rajzolni): elválasztó kártya, utána a fotók külön.
  function diffPayload() {
    const ids: string[] = []
    const blobs: Blob[] = []
    for (const g of diffQueue) {
      const ready = readySheets(stop.id, g, sheetMeta)
      if (ready) { ids.push(...g.ids); blobs.push(...ready); continue }
      const have = g.ids.map((id) => ({ id, blob: fieldBlob(id) })).filter((x): x is { id: string; blob: Blob } => !!x.blob)
      if (have.length === 0) continue
      ids.push(...have.map((x) => x.id))
      blobs.push(...withGroupCards([{ field: g.field, blobs: have.map((x) => x.blob) }], (field, count) => makeGroupCard(fieldMsg(field), count, stop.box_code)))
    }
    return { ids, blobs }
  }

  // 2) küldés a csoportba (a telefon megosztás-menüjén át, mint a hibánál): a box üzenete — a szöveg a kijelzőfotóval.
  // Az eltérés-fotók NEM ebben mennek: a WhatsApp a megosztás szövegét az utolsó képhez köti és külön buborékba teszi,
  // így a szöveg egy véletlen eltérés-fotó alá kerülne. Ezért előbb megy a szöveg a kijelzőfotóval, utána külön az album.
  const share = useMutation({
    mutationFn: async () => {
      // Első sor: box, cím, idő, név — alatta soronként a számok, végül a megjegyzés
      const head = [seqLabel ? `${seqLabel}. box` : null, boxLabel, boxAddress, new Date().toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }), courierName].filter((x): x is string => !!x).join(' – ')
      const lines = [head, ...stopMessageLines(stop), ...itemLines(items)]
      if (stop.note) lines.push(`Megjegyzés: ${stop.note}`)
      const text = lines.join('\n')
      const blobs = [...taken.map((p) => p.blob), ...savedPaths.filter((sp) => !taken.some((p) => p.path === sp)).map((sp) => savedBlobs[sp]).filter((b): b is Blob => !!b)]
      // ha a készülék nem tud képet átadni: a kész szöveg megy a WhatsAppba, az eltérés-fotókat pedig nem kínáljuk utána
      if (!shareOk) { openWhatsApp(text); markDiffSent(stop.id, pendingDiffIds); return 'shared' as ShareResult }
      // kijelzőfotó nélkül: csak a szöveg
      if (blobs.length === 0) { openWhatsApp(text); return 'shared' as ShareResult }
      const res = await sharePhotos(blobs, text, `box-${stop.box_code ?? 'foto'}`)
      if (res === 'unsupported') { openWhatsApp(text); return 'shared' as ShareResult }
      // a „küldve” jelölés nem tarthatja fel a futárt (térerő nélkül később úgyis látszik a fotó)
      if (res === 'shared') void supabase.from('box_sheet_stop_photos').update({ sent_at: new Date().toISOString() }).eq('stop_id', stop.id).is('sent_at', null).then(() => qc.invalidateQueries({ queryKey: ['stop-photos', stop.id] }))
      return res
    },
    onSuccess: (res) => {
      if (res === 'shared') { toast.success('A WhatsAppban válaszd a csoportot és küldd el.'); onSent?.() }
      else if (res === 'cancelled') toast.info('A megosztás megszakadt — újra megpróbálhatod.')
    },
  })
  // 3) az eltérés-fotók a box üzenete UTÁN, egy megosztásban: fajtánként összefűzött képek (fejléc + legfeljebb két fotó).
  // Szöveg NINCS hozzá (az már elöl kiment) — így a WhatsApp az egészet egy albumban hagyja.
  const shareDiffs = useMutation({
    mutationFn: async (): Promise<ShareResult> => {
      const diff = diffPayload()
      if (diff.ids.length === 0) { toast.info('A képek még töltődnek — próbáld újra pár másodperc múlva.'); return 'cancelled' }
      const res = await sharePhotos(diff.blobs, '', `box-${stop.box_code ?? 'foto'}-elteres`)
      if (res === 'shared') { markDiffSent(stop.id, diff.ids); dropSheets(diff.ids); toast.success('A WhatsAppban válaszd a csoportot és küldd el.') }
      else if (res === 'cancelled') toast.info('A megosztás megszakadt — újra megpróbálhatod.')
      else toast.error('A képek megosztása ezen a készüléken nem sikerült.')
      return res
    },
  })
  useImperativeHandle(ref, () => ({ share: () => share.mutateAsync(), shareDiffs: () => shareDiffs.mutateAsync() }))
  // ha a fotók közt van már elküldött, a megálló „küldve” (újranyitáskor is)
  const anySent = (saved ?? []).some((p) => !!p.sent_at)
  useEffect(() => { if (anySent) onSent?.() }, [anySent]) // eslint-disable-line react-hooks/exhaustive-deps
  // Kitöltő módban a kiolvasás a fotó elkészülte után magától indul (nem kell külön gomb)
  const autoRead = useRef(false)
  useEffect(() => {
    if (!fill || !autoRead.current || read.isPending) return
    if (photos.some((p) => !p.path)) { autoRead.current = false; read.mutate() }
    // read.isPending is függőség: a kiolvasás KÖZBEN készült (még fel nem töltött) fotó a végén sorra kerül
  }, [photos, fill, read.isPending]) // eslint-disable-line react-hooks/exhaustive-deps

  if (readOnly) {
    return (saved?.length ?? 0) > 0 ? (
      <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
        {saved!.map((p) => p.storage_path && <div key={p.id} style={{ width: 64 }}><PhotoThumb path={p.storage_path} /></div>)}
      </div>
    ) : <div className="tiny muted">Ehhez a boxhoz nincs fotó.</div>
  }

  return (
    <div className="stack" style={{ gap: 8, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
      {!fill && <div className="small" style={{ fontWeight: 700 }}><Icon name="camera" size={16} style={{ verticalAlign: -3 }} /> Fotó a box kijelzőjéről</div>}
      {/* kitöltő módban, amíg nincs fotó: egy nagy gomb — egy koppintás a kamera */}
      {fill && photos.length === 0 && savedPaths.length === 0 && (
        <button type="button" className="btn" style={{ minHeight: 64, fontSize: 17 }} onClick={() => setCamOpen(true)}>
          <Icon name="camera" size={24} />Fotó a kijelzőről
        </button>
      )}
      {(!fill || photos.length > 0 || savedPaths.length > 0) && (
      <div className="grid-3" style={{ gap: 6 }}>
        {photos.map((p, i) => (
          <PhotoSlot key={i} label={photoLabel(i)} photo={p} onCapture={(cp) => { setAi(null); setPhotos((prev) => prev.map((x, j) => (j === i ? cp : x))) }} />
        ))}
        {photos.length < MAX_STOP_PHOTOS && (
          <button type="button" className="thumb thumb-empty" style={{ cursor: 'pointer', color: photos.length ? 'var(--primary)' : undefined }} onClick={() => setCamOpen(true)}>
            <div style={{ textAlign: 'center' }}>
              <Icon name={photos.length || fill ? 'plus' : 'camera'} size={photos.length || fill ? 24 : 28} />
              <div className="tiny" style={{ marginTop: photos.length || fill ? 0 : 4 }}>{photos.length || fill ? 'még egy fotó' : photoLabel(0)}</div>
            </div>
          </button>
        )}
      </div>
      )}
      {camOpen && (
        <CameraCapture
          title={photoLabel(photos.length)}
          onCancel={() => setCamOpen(false)}
          onCapture={(blob, previewUrl) => { setAi(null); autoRead.current = true; setPhotos((prev) => [...prev, { blob, previewUrl }]); setCamOpen(false) }}
        />
      )}
      {fill && read.isPending && <div className="small row" style={{ gap: 8 }}><div className="spinner" style={{ width: 18, height: 18 }} />Kiolvasás a fotóról…</div>}
      {fill && hasAny && !read.isPending && !ai && <button type="button" className="link-btn tiny" style={{ padding: 0, textAlign: 'left' }} onClick={() => read.mutate()}><Icon name="sparkles" size={12} /> Kiolvasás újra a fotóról</button>}
      {!fill && hasAny && (
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" style={{ flex: 1 }} disabled={read.isPending} onClick={() => read.mutate()}>
            <Icon name="sparkles" size={14} />{read.isPending ? 'Kiolvasás…' : 'Kiolvasás (AI)'}
          </button>
          <button type="button" className="btn secondary sm" style={{ flex: 1 }} disabled={share.isPending || !shareOk} title={shareOk ? undefined : 'Ezen a készüléken nem támogatott a kép megosztása'} onClick={() => share.mutate()}>
            <Icon name="send" size={14} />Küldés a csoportba
          </button>
        </div>
      )}
      {/* az eltérés-fotók a box üzenete után, külön albumban mennek — a kitöltő képernyőn ezt a fő gomb kínálja */}
      {!fill && pendingDiffIds.length > 0 && (
        <button type="button" className="btn secondary sm" disabled={shareDiffs.isPending || !shareOk} onClick={() => shareDiffs.mutate()}>
          <Icon name="send" size={14} />Eltérés-fotók küldése ({pendingDiffIds.length} kép)
        </button>
      )}
      {/* ha már minden eltérés-fotó kiment, de újra kell: visszaáll „még nem volt elküldve” állapotba, és a gombok újra megjelennek */}
      {!fill && diffQueue.length === 0 && countFieldPhotos(fieldPhotos) > 0 && (
        <button type="button" className="link-btn tiny" style={{ padding: 0, textAlign: 'left' }} onClick={() => resetDiffSent(stop.id)}>az eltérés-fotók még nem mentek el — küldés újra</button>
      )}
      {ai && (
        <div className="tiny" style={{ padding: '6px 8px', borderRadius: 8, background: 'var(--primary-ghost)' }}>
          {/* Magyarázat nélkül: csak annyi, hogy gépi olvasat, és át kell nézni */}
          <strong>AI olvasat</strong> — nem 100%, ellenőrizd a számokat.
        </div>
      )}
      {(saved?.length ?? 0) > 0 && (
        <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          {saved!.map((p) => p.storage_path && (
            <div key={p.id} style={{ width: 64, position: 'relative' }}>
              <PhotoThumb path={p.storage_path} />
              {p.sent_at && <span className="badge success" style={{ position: 'absolute', right: 2, bottom: 2, fontSize: 9, padding: '0 4px' }}>küldve</span>}
            </div>
          ))}
        </div>
      )}
      {!fill && <div className="tiny muted">A kép az appban marad; a „Küldés a csoportba” a WhatsAppba küldi a szöveggel.</div>}
    </div>
  )
})
export default StopPhotos
