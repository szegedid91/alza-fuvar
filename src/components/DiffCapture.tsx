import { useState, useSyncExternalStore } from 'react'
import type { BoxStop } from '../lib/boxSheet'
import { PICK_ORDER, counterAfterPhoto, fieldMsg, fieldShareOrder, fieldShotsVersion, localFieldShots, subscribeFieldShots, type DiffFieldKey, type FieldPhoto } from '../lib/stopFieldPhotos'
import { useAddFieldPhoto } from '../hooks/useAddFieldPhoto'
import CameraCapture from './CameraCapture'
import Icon from './Icon'

// „Eltérés fotó”: a hibák vegyesen jönnek, ahogy a futár sorban olvassa be a csomagokat — ezért ELŐBB fotóz,
// és utána EGY koppintással megmondja, milyen eltérés. Nem kell előre fajtát választani, sem az Eltérések listában
// keresgélni: a képeket fajtánként az app rakja össze, a számlálót is ő lépteti.
type Stage = { kind: 'idle' } | { kind: 'camera' } | { kind: 'pick'; blob: Blob; url: string } | { kind: 'saved'; field: DiffFieldKey; count: number }

export default function DiffCapture({ stop, fieldPhotos, onPatch }: {
  stop: BoxStop; fieldPhotos?: Record<string, FieldPhoto[]>; onPatch: (patch: Partial<BoxStop>) => void
}) {
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  useSyncExternalStore(subscribeFieldShots, fieldShotsVersion)
  const add = useAddFieldPhoto(stop.id)
  // a megálló összes eltérés-fotója (a mentettek és a még feltöltés alatt lévők együtt)
  const all = fieldShareOrder(fieldPhotos, localFieldShots(stop.id))

  const dropShot = (url: string) => { try { URL.revokeObjectURL(url) } catch { /* nem kritikus */ } }

  function pick(field: DiffFieldKey, shot: { blob: Blob; url: string }) {
    const count = all.filter((p) => p.field === field).length + 1
    add.mutate({ id: crypto.randomUUID(), field, blob: shot.blob })
    // a számláló legalább annyi, ahány fotó van a fajtából (ha a képen több csomag van, a futár átírhatja)
    const next = counterAfterPhoto(Number(stop[field] ?? 0), count)
    if (next !== Number(stop[field] ?? 0)) onPatch({ [field]: next })
    dropShot(shot.url)
    setStage({ kind: 'saved', field, count })
  }

  return (
    <>
      <button type="button" className="btn secondary" style={{ minHeight: 56, fontSize: 16 }} onClick={() => setStage({ kind: 'camera' })}>
        <Icon name="camera" size={20} />Eltérés fotó{all.length > 0 ? ` · eddig ${all.length} kép` : ' (hibás csomag)'}
      </button>

      {stage.kind === 'camera' && (
        <CameraCapture title="Eltérés fotó — a csomagról" onCancel={() => setStage({ kind: 'idle' })}
          onCapture={(blob, url) => setStage({ kind: 'pick', blob, url })} />
      )}

      {stage.kind === 'pick' && (
        <div className="diff-pick" role="dialog" aria-label="Milyen eltérés?">
          <img src={stage.url} alt="A most készült fotó" className="diff-pick-photo" />
          <div className="diff-pick-title">Milyen eltérés?</div>
          <div className="diff-pick-grid">
            {PICK_ORDER.map((key, i) => (
              <button key={key} type="button" className={`btn ${i < 3 ? '' : 'ghost'} diff-pick-btn`} onClick={() => pick(key, stage)}>
                {fieldMsg(key)}
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={() => { dropShot(stage.url); setStage({ kind: 'camera' }) }}>
              <Icon name="camera" size={14} />Újra fotózom
            </button>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={() => { dropShot(stage.url); setStage({ kind: 'idle' }) }}>Mégse</button>
          </div>
        </div>
      )}

      {stage.kind === 'saved' && (
        <div className="diff-pick" role="dialog" aria-label="Elmentve">
          <div className="diff-pick-done">
            <Icon name="check-circle" size={56} />
            <div className="diff-pick-title">Elmentve</div>
            <div className="small">{fieldMsg(stage.field)} · {stage.count}. kép</div>
            <div className="tiny muted">A számláló: {Number(stop[stage.field] ?? 0)} db — ha a képen több csomag volt, az Eltéréseknél átírhatod.</div>
          </div>
          <button type="button" className="btn" style={{ minHeight: 60, fontSize: 17 }} onClick={() => setStage({ kind: 'camera' })}>
            <Icon name="camera" />Még egy fotó
          </button>
          <button type="button" className="btn ghost" style={{ minHeight: 56, fontSize: 16 }} onClick={() => setStage({ kind: 'idle' })}>Kész</button>
        </div>
      )}
    </>
  )
}

