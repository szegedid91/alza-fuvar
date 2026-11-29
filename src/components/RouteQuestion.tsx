import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { errMsg } from '../lib/errors'
import { toast } from '../lib/toast'
import type { RouteQuestion as Question, RouteOption } from '../hooks/useRouteQuestion'
import ConfirmButton from './ConfirmButton'
import Icon from './Icon'

// „Melyik járatot viszed?” — megérkezés után, ha a futárnak a mostani körére nincs járat a beosztásban.
// Egy nagy gomb járatonként (csak a szabadok). A választás bekerül a beosztásba, a vezetők értesítést kapnak,
// hogy nem volt járatra osztva. Amíg a kérdés él, a „Kiindultam” nem látszik — de senki nem ragad itt:
// van „Egyik sem”, és ha a mentés nem megy (nincs térerő), tovább lehet lépni járat nélkül.
export default function RouteQuestion({ question, onSkip }: { question: Question; onSkip: () => void }) {
  const qc = useQueryClient()
  const [err, setErr] = useState<string | null>(null)
  const routes = question.routes ?? []

  const claim = useMutation({
    mutationFn: async (r: RouteOption | null) => {
      const { data, error } = await supabase.rpc('claim_route', { p_route_id: r?.route_id ?? null })
      if (error) throw error
      return data as unknown as { code: string | null; round: number }
    },
    onSuccess: async (r) => {
      setErr(null)
      toast.success(r.code ? `${r.code} járat beírva a beosztásodba. A vezetők értesítést kaptak.` : 'Jeleztük a vezetőknek, hogy nincs járatod.')
      await qc.invalidateQueries() // járat-kártya, beosztás, jelzések szövege — minden a járattól függ
    },
    onError: (e) => {
      setErr(errMsg(e, 'A mentés nem sikerült'))
      void qc.invalidateQueries({ queryKey: ['route-question'] }) // ha közben más vitte el, a lista frissül
    },
  })

  return (
    <div className="card primary stack" style={{ gap: 10 }}>
      <div className="card-title" style={{ margin: 0 }}><Icon name="map" />Melyik járatot viszed?</div>
      <div className="small">
        A beosztásban nincs járatod{question.round ? ` a(z) ${question.round}. körre` : ''}. {routes.length > 0 ? 'Koppints arra, amelyiket viszed.' : 'Most nincs szabad járat.'}
      </div>
      {routes.length > 0 && (
        <div className="route-pick">
          {routes.map((r) => (
            <ConfirmButton key={r.route_id} className="btn route-pick-btn" confirmLabel={`Biztos? ${r.code}`} disabled={claim.isPending} onConfirm={() => claim.mutate(r)}>
              <span className="route-pick-code">{r.code}</span>
              <span className="tiny" style={{ opacity: 0.85 }}>{r.stops > 0 ? `${r.stops} box` : 'járat'}</span>
            </ConfirmButton>
          ))}
        </div>
      )}
      {err && <div className="alert error">{err}</div>}
      <ConfirmButton className={routes.length > 0 ? 'btn ghost sm' : 'btn'} confirmLabel="Biztos? Jelzés a vezetőnek" disabled={claim.isPending} onConfirm={() => claim.mutate(null)}>
        <Icon name="bell" size={14} />{routes.length > 0 ? 'Egyik sem ezek közül' : 'Jelzés a vezetőnek'}
      </ConfirmButton>
      {/* ha a mentés nem megy (pl. nincs térerő), ne ragadjon itt: mehet tovább, a járatot a vezető írja be */}
      {err && <button type="button" className="link-btn tiny" onClick={onSkip}>Tovább járat nélkül</button>}
      <div className="tiny muted">A vezetők értesítést kapnak, hogy nem voltál járatra osztva.</div>
    </div>
  )
}
