import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useAuth } from '../context/AuthContext'
import { submitNow } from '../lib/outbox'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import { forgetFieldBlob, rememberFieldBlob, type FieldPhoto } from '../lib/stopFieldPhotos'
import CameraCapture from './CameraCapture'
import PhotoThumb from './PhotoThumb'
import ConfirmButton from './ConfirmButton'
import Icon from './Icon'

// Fotó egy eltérés-számláló mellé a Box-lapon (pl. egy kép több túlméretes csomagról).
// A kép az elkészültekor azonnal mentődik — a helyi soron át, gyenge netnél sorba áll és később felmegy.
export default function FieldPhotos({ stopId, field, label, photos, boxCode = null }: {
  stopId: string; field: string; label: string; photos: FieldPhoto[]
  // a box kódja a csoportba menő kép feliratához
  boxCode?: string | null
}) {
  const { currentWorkspaceId } = useWorkspace()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [cam, setCam] = useState(false)
  // a most készült képek helyben is megvannak: azonnal látszanak, akkor is, ha a feltöltés még sorban áll
  const [local, setLocal] = useState<{ id: string; url: string; queued?: boolean }[]>([])
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['stop-field-photos'] })

  const add = useMutation({
    mutationFn: async (shot: { id: string; blob: Blob }) => {
      if (!currentWorkspaceId) throw new Error('Nincs kiválasztott munkaterület')
      const r = await submitNow({
        id: shot.id, table: 'box_stop_field_photos', op: 'insert', label: `Eltérés-fotó (${label})`,
        values: { id: shot.id, workspace_id: currentWorkspaceId, stop_id: stopId, field, storage_path: null, created_by: profile?.id ?? null },
        photo: { workspaceId: currentWorkspaceId, folder: `boxfields/${stopId}`, id: shot.id, column: 'storage_path', blob: shot.blob },
      })
      return r.queued
    },
    onSuccess: (queued, shot) => {
      invalidate()
      if (!queued) return
      setLocal((p) => p.map((x) => (x.id === shot.id ? { ...x, queued: true } : x)))
      toast.info('Nincs net — a fotó sorba állt, kapcsolatnál felmegy.')
    },
    onError: (e, shot) => { forgetFieldBlob(shot.id); setLocal((p) => p.filter((x) => x.id !== shot.id)); toast.error(errMsg(e, 'A fotó mentése nem sikerült')) },
  })
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from('box_stop_field_photos').delete().eq('id', id); if (error) throw error },
    onSuccess: (_d, id) => { forgetFieldBlob(id); setLocal((p) => p.filter((x) => x.id !== id)); invalidate() },
    onError: (e) => toast.error(errMsg(e, 'A törlés nem sikerült')),
  })

  const saved = photos.filter((p) => !!p.storage_path)
  const pending = local.filter((l) => !saved.some((p) => p.id === l.id))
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
          {pending.map((l) => (
            <div key={l.id} style={{ minWidth: 0 }}>
              <img src={l.url} alt={`${label} fotó`} className="thumb" />
              <span className="tiny muted" style={{ display: 'block', textAlign: 'center' }}>{l.queued ? 'sorban áll' : 'mentés…'}</span>
            </div>
          ))}
        </div>
      )}
      {cam && (
        <CameraCapture title={`${label} — fotó`} onCancel={() => setCam(false)}
          onCapture={(blob, url) => { const id = crypto.randomUUID(); rememberFieldBlob(id, stopId, field, blob, boxCode); setLocal((p) => [...p, { id, url }]); setCam(false); add.mutate({ id, blob }) }} />
      )}
    </div>
  )
}
