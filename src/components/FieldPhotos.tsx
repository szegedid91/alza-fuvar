import { useState, useSyncExternalStore } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import { fieldPreviewUrl, fieldShotsVersion, forgetFieldBlob, localFieldShots, subscribeFieldShots, type FieldPhoto } from '../lib/stopFieldPhotos'
import { useAddFieldPhoto } from '../hooks/useAddFieldPhoto'
import CameraCapture from './CameraCapture'
import PhotoThumb from './PhotoThumb'
import ConfirmButton from './ConfirmButton'
import Icon from './Icon'

// Fotó egy eltérés-számláló mellé a Box-lapon (pl. egy kép több túlméretes csomagról).
// A kép az elkészültekor azonnal mentődik — a helyi soron át, gyenge netnél sorba áll és később felmegy.
// Itt látszanak azok a képek is, amiket a futár a nagy „Eltérés fotó” gombbal készített és ehhez a fajtához sorolt.
export default function FieldPhotos({ stopId, field, label, photos }: { stopId: string; field: string; label: string; photos: FieldPhoto[] }) {
  const qc = useQueryClient()
  const [cam, setCam] = useState(false)
  useSyncExternalStore(subscribeFieldShots, fieldShotsVersion)
  const add = useAddFieldPhoto(stopId)
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from('box_stop_field_photos').delete().eq('id', id); if (error) throw error },
    onSuccess: (_d, id) => { forgetFieldBlob(id); void qc.invalidateQueries({ queryKey: ['stop-field-photos'] }) },
    onError: (e) => toast.error(errMsg(e, 'A törlés nem sikerült')),
  })

  const saved = photos.filter((p) => !!p.storage_path)
  // a most készült, még fel nem töltött (vagy sorban álló) képek: helyben megvannak, azonnal látszanak
  const pending = localFieldShots(stopId).filter((s) => s.field === field && !saved.some((p) => p.id === s.id))
  const count = saved.length + pending.length

  return (
    <div className="diff-photos">
      {/* a gomb mindig felül: így a két oszlop gombjai egy vonalban maradnak, a képek alatta sorakoznak */}
      <button type="button" className="btn ghost sm" aria-label={`Fotó: ${label}`} onClick={() => setCam(true)}>
        <Icon name="camera" size={14} />{count > 0 ? 'Még egy' : 'Fotó'}
      </button>
      {count > 0 && (
        <div className="diff-thumbs">
          {saved.map((p) => (
            <div key={p.id} style={{ minWidth: 0 }}>
              <PhotoThumb path={p.storage_path} alt={`${label} fotó`} />
              <ConfirmButton className="link-btn tiny" confirmLabel="biztos?" onConfirm={() => remove.mutate(p.id)}>törlés</ConfirmButton>
            </div>
          ))}
          {pending.map((l) => {
            const url = fieldPreviewUrl(l.id)
            return (
              <div key={l.id} style={{ minWidth: 0 }}>
                {url ? <img src={url} alt={`${label} fotó`} className="thumb" /> : <div className="thumb thumb-empty" />}
                <span className="tiny muted" style={{ display: 'block', textAlign: 'center' }}>feltöltés…</span>
              </div>
            )
          })}
        </div>
      )}
      {cam && (
        <CameraCapture title={`${label} — fotó`} onCancel={() => setCam(false)}
          onCapture={(blob, url) => { try { URL.revokeObjectURL(url) } catch { /* nem kritikus */ } setCam(false); add.mutate({ id: crypto.randomUUID(), field, blob }) }} />
      )}
    </div>
  )
}
