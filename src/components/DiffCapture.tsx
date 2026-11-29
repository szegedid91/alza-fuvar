import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { BoxStop } from '../lib/boxSheet'
import { captureVideoFrame } from '../lib/image'
import { getCameraStream } from '../lib/camera'
import { TEST_MODE } from '../lib/testMode'
import { PICK_ORDER, counterAfterPhoto, fieldMsg, fieldShareOrder, fieldShotsVersion, localFieldShots, subscribeFieldShots, type DiffFieldKey, type FieldPhoto } from '../lib/stopFieldPhotos'
import { useAddFieldPhoto } from '../hooks/useAddFieldPhoto'
import TestCameraPick from './TestCameraPick'
import Icon from './Icon'

// „Eltérés fotó”: a hibák vegyesen jönnek, ahogy a futár sorban olvassa be a csomagokat. Ezért a kamera képe alatt
// a FAJTÁK gombjai vannak, és amelyiket megnyomja, az egyszerre FOTÓZ és el is teszi a képet abba a fajtába.
// A kamera nyitva marad: a következő hiba megint egyetlen koppintás, akármilyen fajta. Nem kell előre fajtát
// választani, sem az Eltérések listában keresgélni — a képeket fajtánként az app rakja össze, a számlálót is ő lépteti.
const MAIN = PICK_ORDER.slice(0, 3) // a három leggyakoribb a kamera alatt, nagy gombon
const REST = PICK_ORDER.slice(3) // a többi a „Más” gomb mögött

export default function DiffCapture({ stop, fieldPhotos, onPatch }: {
  stop: BoxStop; fieldPhotos?: Record<string, FieldPhoto[]>; onPatch: (patch: Partial<BoxStop>) => void
}) {
  const [open, setOpen] = useState(false)
  useSyncExternalStore(subscribeFieldShots, fieldShotsVersion)
  const add = useAddFieldPhoto(stop.id)
  // a megálló összes eltérés-fotója (a mentettek és a még feltöltés alatt lévők együtt)
  const all = fieldShareOrder(fieldPhotos, localFieldShots(stop.id))
  // a számláló a nyitott kamera alatt több fotó után is jól lépjen: a megálló frissülésére nem várunk
  const counters = useRef<Record<string, number>>({})
  useEffect(() => { counters.current = {} }, [stop.id])

  function save(field: DiffFieldKey, blob: Blob): number {
    const count = all.filter((p) => p.field === field).length + 1
    add.mutate({ id: crypto.randomUUID(), field, blob })
    // a számláló legalább annyi, ahány fotó van a fajtából (ha a képen több csomag van, a futár átírhatja)
    const current = Math.max(Number(stop[field] ?? 0), counters.current[field] ?? 0)
    const next = counterAfterPhoto(current, count)
    counters.current[field] = next
    if (next !== Number(stop[field] ?? 0)) onPatch({ [field]: next })
    return count
  }

  return (
    <>
      <button type="button" className="btn secondary" style={{ minHeight: 56, fontSize: 16 }} onClick={() => setOpen(true)}>
        <Icon name="camera" size={20} />Eltérés fotó{all.length > 0 ? ` · eddig ${all.length} kép` : ' (hibás csomag)'}
      </button>
      {open && <DiffCamera total={all.length} onShot={save} onClose={() => setOpen(false)} />}
    </>
  )
}

// A kamera: a kép alatt a fajták gombjai az exponáló gombok.
function DiffCamera({ total, onShot, onClose }: { total: number; onShot: (field: DiffFieldKey, blob: Blob) => number; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [snapping, setSnapping] = useState(false)
  const [more, setMore] = useState(false)
  // visszajelzés a legutóbbi fotóról: „✓ Érvénytelen kód · 2. kép” (pár másodpercig látszik)
  const [last, setLast] = useState<{ field: DiffFieldKey; count: number; at: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const stream = await getCameraStream({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await Promise.resolve(videoRef.current.play()).catch(() => {})
        }
        setReady(true)
      } catch (e) {
        setError(e instanceof Error && e.name === 'NotAllowedError'
          ? 'A kamera hozzáférés megtagadva. Engedélyezd a böngésző beállításaiban.'
          : 'Nem sikerült elindítani a kamerát.')
      }
    })()
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((t) => t.stop()) }
  }, [])

  useEffect(() => {
    if (!last) return
    const t = setTimeout(() => setLast((l) => (l?.at === last.at ? null : l)), 2500)
    return () => clearTimeout(t)
  }, [last])

  async function shoot(field: DiffFieldKey) {
    const video = videoRef.current
    if (!video || snapping || !ready) return
    setSnapping(true)
    try {
      const blob = await captureVideoFrame(video)
      if (!blob) return
      const count = onShot(field, blob)
      setLast({ field, count, at: Date.now() })
      setMore(false)
    } finally {
      setSnapping(false)
    }
  }

  const off = !ready || !!error || snapping
  return (
    <div className="camera-overlay" role="dialog" aria-label="Eltérés fotó">
      <div className="camera-head">
        <span>Eltérés fotó</span>
        {import.meta.env.DEV && TEST_MODE && <TestCameraPick />}
        <button type="button" className="btn sm auto" onClick={onClose}>Kész{total > 0 ? ` · ${total} kép` : ''}</button>
      </div>
      {error ? (
        <div className="camera-body"><div className="alert error">{error}</div></div>
      ) : (
        <div className="camera-body">
          <video ref={videoRef} playsInline muted className="camera-video" />
          {snapping && <div className="diff-cam-flash" />}
          {last && <div className="diff-cam-last" role="status"><Icon name="check-circle" size={18} />{fieldMsg(last.field)} · {last.count}. kép</div>}
        </div>
      )}
      <div className="diff-cam-foot">
        <div className="diff-cam-hint">{more ? 'Válaszd ki a fajtát — a gomb fotóz is' : 'Milyen a hiba? A gomb fotóz is.'}</div>
        <div className="diff-cam-grid">
          {(more ? REST : MAIN).map((key) => (
            <button key={key} type="button" className="btn diff-cam-btn" disabled={off} onClick={() => void shoot(key)}>
              <Icon name="camera" size={16} />{fieldMsg(key)}
            </button>
          ))}
          <button type="button" className="btn ghost diff-cam-btn" onClick={() => setMore((m) => !m)}>{more ? 'Vissza' : 'Más…'}</button>
        </div>
      </div>
    </div>
  )
}
