import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useWorkspace } from '../context/WorkspaceContext'
import { useAuth } from '../context/AuthContext'
import { submitNow } from '../lib/outbox'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import { fieldShort, forgetFieldBlob, rememberFieldBlob } from '../lib/stopFieldPhotos'

// Eltérés-fotó mentése egy megállóhoz: a kép azonnal megjegyződik helyben (látszik és küldhető, amíg a feltöltés tart),
// a mentés a helyi soron át megy — gyenge netnél sorba áll és később felmegy.
export function useAddFieldPhoto(stopId: string) {
  const { currentWorkspaceId } = useWorkspace()
  const { profile } = useAuth()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (shot: { id: string; field: string; blob: Blob }) => {
      if (!currentWorkspaceId) throw new Error('Nincs kiválasztott munkaterület')
      const r = await submitNow({
        id: shot.id, table: 'box_stop_field_photos', op: 'insert', label: `Eltérés-fotó (${fieldShort(shot.field)})`,
        values: { id: shot.id, workspace_id: currentWorkspaceId, stop_id: stopId, field: shot.field, storage_path: null, created_by: profile?.id ?? null },
        photo: { workspaceId: currentWorkspaceId, folder: `boxfields/${stopId}`, id: shot.id, column: 'storage_path', blob: shot.blob },
      })
      return r.queued
    },
    onMutate: (shot) => { rememberFieldBlob(shot.id, stopId, shot.field, shot.blob) },
    onSuccess: (queued) => {
      void qc.invalidateQueries({ queryKey: ['stop-field-photos'] })
      if (queued) toast.info('Nincs net — a fotó sorba állt, kapcsolatnál felmegy.')
    },
    onError: (e, shot) => { forgetFieldBlob(shot.id); toast.error(errMsg(e, 'A fotó mentése nem sikerült')) },
  })
}
