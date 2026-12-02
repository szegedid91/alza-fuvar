import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useAuth } from '../context/AuthContext'
import { useRealtimeInvalidate } from '../hooks/useRealtime'
import { resolveNames } from '../lib/names'
import { getCurrentPosition } from '../lib/geo'
import { parseHuNumber } from '../lib/labels'
import { addDays } from '../lib/calendar'
import { fetchAll } from '../lib/fetchAll'
import { useCrewConflicts } from '../lib/crewConflicts'
import { useWaiveInspection } from '../lib/photoHelp'
import { toast } from '../lib/toast'
import { Link } from 'react-router'
import Icon, { type IconName } from '../components/Icon'
import Skeleton from '../components/Skeleton'
import ConfirmButton from '../components/ConfirmButton'
import PhotoThumb from '../components/PhotoThumb'
import RouteProgressCard from '../components/RouteProgressCard'
import HelpSessionsCard from '../components/HelpSessionsCard'
import { STATUS_META, type StatusKind } from '../lib/groupMessage'
import { errMsg } from '../lib/errors'
import { operationalDayISO } from '../lib/workDay'
import { inspectionRequiredFor } from '../lib/inspectionRule'
import { SwitchRow } from '../components/Switch'

// Túl sokan egy autón (Box = 1 fő): ezt a vezetőnek kell rendeznie — vagy a
// tévesen becsekkolt embert kijelentkezteti innen, vagy a munkatárs maga vált
// autót. Amíg a nyitott becsekkolások száma a létszám fölött van, itt marad.
function CrewConflictsCard() {
  const qc = useQueryClient()
  const { data: conflicts } = useCrewConflicts()
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })

  const checkout = useMutation({
    mutationFn: async (checkinId: string) => {
      const { error } = await supabase.from('check_ins')
        .update({ checked_out_at: new Date().toISOString() })
        .eq('id', checkinId).is('checked_out_at', null)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Kijelentkeztetve — az autón maradók listája frissült.')
      void qc.invalidateQueries({ queryKey: ['crew-conflicts'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => toast.error('Nem sikerült: ' + (errMsg(e, 'ismeretlen hiba'))),
  })

  if (!conflicts || conflicts.length === 0) return null
  return (
    <div className="card stack" style={{ borderColor: 'var(--danger)', borderWidth: 2, gap: 12 }}>
      <div className="card-title" style={{ margin: 0, color: 'var(--danger)' }}>
        <Icon name="users" />Megoldandó: túl sokan egy autón ({conflicts.length})
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Több nyitott becsekkolás van, mint ahány fős az autó. Aki valójában nem ezen dolgozik, azt jelentkeztesd ki itt — vagy ő váltson át a saját autójára a Becsekkolás oldalon.
      </p>
      {conflicts.map((c) => (
        <div key={c.carId} className="stack" style={{ gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div className="between">
            <span className="num" style={{ fontSize: 16 }}>{c.plate}</span>
            <span className="badge danger">{c.people.length} fő · {c.capacity} fős{c.category ? ` (${c.category})` : ''}</span>
          </div>
          {c.people.map((p) => (
            <div key={p.checkinId} className="stack" style={{ gap: 4 }}>
              <div className="between" style={{ gap: 8 }}>
                <span className="small row" style={{ gap: 6, minWidth: 0, fontWeight: 600 }}>
                  <Icon name="user" size={14} className="muted" />{p.name}
                </span>
                <span className="tiny muted" style={{ flexShrink: 0 }}>{hhmm(p.checkedInAt)}</span>
              </div>
              <div className="between" style={{ gap: 8 }}>
                <span className="tiny muted">{p.flagged ? 'A figyelmeztetés ellenére csekkolt be' : 'Előbb volt az autón'}</span>
                <ConfirmButton className="btn danger-outline sm" confirmLabel="Biztos? Igen" disabled={checkout.isPending}
                  onConfirm={() => checkout.mutate(p.checkinId)}>
                  <Icon name="log-out" size={14} />Kijelentkeztetés
                </ConfirmButton>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// Fotó nélküli becsekkolások: a becsekkolás a körbefotózással teljes — amíg
// nincs meg, a munkatárs napja áll. A vezető ITT, a saját fiókjából engedheti
// tovább fotó nélkül (naplózva, a név rákerül a becsekkolásra).
interface PendingPhoto { checkinId: string; name: string; plate: string; checkedInAt: string; helpAt: string | null }
function PhotoPendingCard({ items }: { items: PendingPhoto[] }) {
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })
  const waive = useWaiveInspection()
  if (items.length === 0) return null
  const asking = items.filter((i) => i.helpAt).length
  return (
    <div className="card stack" style={{ borderColor: asking ? 'var(--danger)' : 'var(--warning)', borderWidth: asking ? 2 : 1, gap: 10 }}>
      <div className="card-title" style={{ margin: 0, color: asking ? 'var(--danger)' : undefined }}>
        <Icon name="camera" />Becsekkolás fotó nélkül ({items.length}){asking ? ` · ${asking} engedélyt kér` : ''}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Amíg az autó nincs körbefotózva, a munkatárs nem tud tankolni, takarítani, Box-lapot vezetni és a napot lezárni. Ha indokolt, itt engedheted tovább fotó nélkül — a nevedet a becsekkolás és a napló őrzi.
      </p>
      {items.map((p) => (
        <div key={p.checkinId} className="stack" style={{ gap: 4, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          <div className="between" style={{ gap: 8 }}>
            <span className="small" style={{ fontWeight: 700, minWidth: 0 }}>{p.name} <span className="muted" style={{ fontWeight: 500 }}>· {p.plate}</span></span>
            <span className="tiny muted" style={{ flexShrink: 0 }}>becsekkolt {hhmm(p.checkedInAt)}</span>
          </div>
          <div className="between" style={{ gap: 8 }}>
            {p.helpAt
              ? <span className="badge danger"><Icon name="bell" />Engedélyt kér {hhmm(p.helpAt)}</span>
              : <span className="tiny muted">még nem fotózott</span>}
            <ConfirmButton className="btn sm auto" confirmLabel="Biztos? Továbbengedem" disabled={waive.isPending} onConfirm={() => waive.mutate(p.checkinId)}>
              <Icon name="shield-check" size={14} />Továbbengedés fotó nélkül
            </ConfirmButton>
          </div>
        </div>
      ))}
    </div>
  )
}

// Figyelmeztetés-fajták ikonja és (ha van) a részletező oldal
const FLAG_META: Record<string, { icon: IconName; to?: string }> = {
  km: { icon: 'fuel', to: '/riportok' }, geo: { icon: 'map-pin', to: '/tortenet' }, issue: { icon: 'wrench', to: '/hibak' },
  noshow: { icon: 'user', to: '/beosztas-szerkeszto' }, insp: { icon: 'camera', to: '/kepek' }, manual: { icon: 'pencil', to: '/tortenet' },
  help: { icon: 'bell', to: '/kepek' }, claim: { icon: 'map', to: '/beosztas-szerkeszto' },
}

// Autó körbefotózása becsekkoláskor: munkaterületenként ki-be kapcsolható (csak admin).
// Kikapcsolva a futár a QR-beolvasás után egyből dolgozhat: nincs fotó-lépés, nincs zár, és a hiányzó fotó
// miatti figyelmeztetések sem mennek ki. Visszakapcsoláskor csak az azután becsekkolóktól kér fotót.
export function InspectionToggleCard() {
  const { profile } = useAuth()
  const { currentWorkspaceId, currentWorkspace, reload } = useWorkspace()
  const qc = useQueryClient()
  const isAdmin = profile?.role === 'admin'
  // frissen olvassuk: a munkaterület-lista csak induláskor töltődik, egy másik admin közben átállíthatta
  const { data: fresh, isLoading } = useQuery({
    queryKey: ['inspection-rule', currentWorkspaceId],
    enabled: isAdmin && !!currentWorkspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('workspaces').select('require_inspection').eq('id', currentWorkspaceId!).maybeSingle()
      if (error) throw error
      return data?.require_inspection !== false
    },
  })
  const save = useMutation({
    mutationFn: async (next: boolean) => {
      const { data, error } = await supabase.from('workspaces').update({ require_inspection: next }).eq('id', currentWorkspaceId!).select('id')
      if (error) throw error
      if (!data || data.length === 0) throw new Error('Ezt csak admin állíthatja.')
    },
    onSuccess: async (_d, next) => {
      qc.setQueryData(['inspection-rule', currentWorkspaceId], next)
      toast.success(next ? 'Bekapcsolva: becsekkolás után kéri az autó körbefotózását.' : 'Kikapcsolva: becsekkolás után nem kér fotót az autóról.')
      await reload()
      for (const key of [['dashboard'], ['today'], ['photo-help']]) void qc.invalidateQueries({ queryKey: key })
    },
    onError: (e) => toast.error('Nem sikerült átállítani: ' + errMsg(e, 'ismeretlen hiba')),
  })
  if (!isAdmin) return null
  const on = fresh ?? currentWorkspace?.require_inspection !== false
  return (
    <div className="card stack">
      <div className="card-title" style={{ margin: 0 }}><Icon name="camera" />Autó körbefotózása</div>
      <SwitchRow title="Fotók kérése becsekkoláskor" on={on} disabled={isLoading || save.isPending} onChange={(v) => save.mutate(v)} />
      <div className="tiny muted">
        {on
          ? 'Becsekkolás után 5 fotót kér az autóról (körbe és a fülke). Enélkül a futár nem tud továbbmenni, csak vezetői engedéllyel.'
          : 'Becsekkolás után nem kér fotót, a futár egyből dolgozhat. A hiányzó fotó miatti figyelmeztetések sem mennek ki. Fotót ettől még bármikor készíthet.'}
      </div>
    </div>
  )
}

// Telephely (geofence) beállítása — nem tilt, csak jelzi a kívül eső be-/kijelentkezést
export function GeofenceCard() {
  const { currentWorkspaceId, currentWorkspace, reload } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [radius, setRadius] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const configured = currentWorkspace?.geo_lat != null && currentWorkspace?.geo_radius_m != null

  function openEditor() {
    setLat(currentWorkspace?.geo_lat != null ? String(currentWorkspace.geo_lat) : '')
    setLng(currentWorkspace?.geo_lng != null ? String(currentWorkspace.geo_lng) : '')
    setRadius(currentWorkspace?.geo_radius_m != null ? String(currentWorkspace.geo_radius_m) : '500')
    setOpen(true)
  }

  async function useCurrent() {
    const gps = await getCurrentPosition()
    if (gps.lat != null && gps.lng != null) { setLat(String(gps.lat)); setLng(String(gps.lng)) }
    else setMsg('Nem sikerült lekérni a pozíciót.')
  }

  async function save(clear = false) {
    if (!currentWorkspaceId) return
    const pLat = clear ? null : parseHuNumber(lat)
    const pLng = clear ? null : parseHuNumber(lng)
    const pRadius = clear ? null : Math.round(parseHuNumber(radius))
    if (!clear) {
      // "1 000" formátum is érvényes; érvénytelen bevitelből ne legyen 1 m-es sugár
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng) || pLat! < -90 || pLat! > 90 || pLng! < -180 || pLng! > 180) {
        setMsg('Érvénytelen koordináta — pl. 47.4979 és 19.0402'); return
      }
      if (!Number.isFinite(pRadius) || pRadius! < 10) {
        setMsg('Érvénytelen sugár — legalább 10 méter legyen'); return
      }
    }
    setBusy(true); setMsg(null)
    // A geofence TÖRLÉSE null értékekkel történik (a függvény elfogadja),
    // a generált típus viszont csak number-t ismer — ezért a cast
    const { error } = await supabase.rpc('set_workspace_geofence', {
      p_workspace_id: currentWorkspaceId,
      p_lat: pLat,
      p_lng: pLng,
      p_radius_m: pRadius,
    } as unknown as { p_workspace_id: string; p_lat: number; p_lng: number; p_radius_m: number })
    setBusy(false)
    if (error) { setMsg('Hiba: ' + error.message); return }
    setOpen(false)
    await reload()
  }

  return (
    <div className="card stack">
      <div className="between">
        <div className="card-title" style={{ margin: 0 }}><Icon name="map-pin" />Telephely (geofence)</div>
        {!open && <button className="btn ghost sm" onClick={openEditor}>{configured ? 'Módosítás' : 'Beállítás'}</button>}
      </div>
      {!open && (
        <div className="tiny muted">
          {configured
            ? `Beállítva · ${currentWorkspace!.geo_radius_m} m sugár. A rendszer bárhol enged be-/kijelentkezni, de jelzi, ha nem itt történt.`
            : 'Nincs beállítva — a be-/kijelentkezés helye nincs ellenőrizve.'}
        </div>
      )}
      {open && (
        <div className="stack">
          <div className="grid-2">
            <div className="field"><label>Szélesség (lat)</label><input className="input" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="47.4979" /></div>
            <div className="field"><label>Hosszúság (lng)</label><input className="input" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="19.0402" /></div>
          </div>
          <div className="field"><label>Sugár (méter)</label><input className="input" inputMode="numeric" value={radius} onChange={(e) => setRadius(e.target.value)} placeholder="500" /></div>
          <button className="btn ghost sm" onClick={() => void useCurrent()}><Icon name="navigation" />Jelenlegi pozícióm használata</button>
          {msg && <div className="alert error">{msg}</div>}
          <div className="btn-grid">
            <button className="btn ghost sm" onClick={() => setOpen(false)}>Mégse</button>
            {configured && <button className="btn danger sm" disabled={busy} onClick={() => void save(true)}>Törlés</button>}
            <button className="btn sm" disabled={busy || !lat || !lng || !radius} onClick={() => void save()}>Mentés</button>
          </div>
        </div>
      )}
    </div>
  )
}

// Hiba-leírás sablonok: a futár a legördülőből választ; itt a vezető kezeli
export function TemplatesCard() {
  const { currentWorkspaceId } = useWorkspace()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const { data: templates } = useQuery({
    queryKey: ['status-templates', currentWorkspaceId],
    enabled: !!currentWorkspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('status_templates').select('*')
        .eq('workspace_id', currentWorkspaceId!).eq('kind', 'issue').order('sort_order').order('text')
      if (error) throw error
      return data ?? []
    },
  })
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['status-templates'] })
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('status_templates').insert({ workspace_id: currentWorkspaceId!, kind: 'issue', text: text.trim(), created_by: profile!.id })
      if (error) throw error
    },
    onSuccess: () => { setText(''); invalidate() },
    onError: (e) => toast.error('Nem sikerült: ' + (errMsg(e, 'ismeretlen hiba'))),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from('status_templates').delete().eq('id', id); if (error) throw error },
    onSuccess: invalidate,
    onError: (e) => toast.error('Nem sikerült: ' + (errMsg(e, 'ismeretlen hiba'))),
  })
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="card-title" style={{ margin: 0 }}><Icon name="file-text" />Hiba-sablonok ({templates?.length ?? 0})</div>
      <div className="tiny muted">A futár a „Hiba jelentése” űrlapon legördülőből választja; a saját szövegét ő is elmentheti sablonnak.</div>
      {(templates ?? []).map((t) => (
        <div key={t.id} className="between" style={{ gap: 8 }}>
          <span className="small" style={{ minWidth: 0 }}>{t.text}</span>
          <ConfirmButton className="btn ghost sm auto" confirmLabel="Törlés?" disabled={remove.isPending} onConfirm={() => remove.mutate(t.id)} style={{ minHeight: 28, padding: '0 8px' }}>
            <Icon name="trash" size={14} />
          </ConfirmButton>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <input className="input" style={{ minHeight: 38, padding: '6px 10px', fontSize: 14 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Új sablon, pl. Box nem nyílik"
          onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) add.mutate() }} />
        <button className="btn sm auto" style={{ minHeight: 38 }} disabled={!text.trim() || add.isPending} onClick={() => add.mutate()} aria-label="Sablon hozzáadása"><Icon name="plus" size={16} /></button>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { currentWorkspaceId, currentWorkspace } = useWorkspace()
  // ÉLŐ nézet: a MUNKANAP szerint (este 18:00-tól a következő nap — az esti 1. kör már oda tartozik)
  const today = operationalDayISO()

  useRealtimeInvalidate(currentWorkspaceId, ['check_ins', 'fuel_logs', 'car_inspections', 'shifts', 'car_issues', 'status_events'], [['dashboard'], ['crew-conflicts'], ['photo-help']])

  const { data, isLoading, error: loadError } = useQuery({
    queryKey: ['dashboard', currentWorkspaceId, today],
    enabled: !!currentWorkspaceId,
    refetchInterval: 60000,
    queryFn: async () => {
      const ws = currentWorkspaceId!
      // LOG-08: bármelyik lekérdezés hibája a teljes kártyát hibásnak jelöli — RLS/timeout/kiesés
      // esetén NE zöld „minden rendben” látsszon
      const results = await Promise.all([
          supabase.from('cars').select('id, plate, label').eq('workspace_id', ws),
          supabase.from('check_ins').select('id, car_id, user_id, checked_in_at, checked_out_at, outside_geofence, out_outside_geofence, manual_checkin, inspection_waived_at, inspection_help_requested_at').eq('workspace_id', ws).eq('work_date', today),
          supabase.from('shifts').select('car_id, driver_id, loader_id, trainee_id').eq('workspace_id', ws).eq('work_date', today),
          supabase.from('fuel_logs').select('car_id, km_warning, odometer_km').eq('workspace_id', ws).eq('work_date', today),
          supabase.from('car_inspections').select('car_id, created_at').eq('workspace_id', ws).eq('work_date', today).not('completed_at', 'is', null),
          supabase.from('car_issues').select('id, car_id, status').eq('workspace_id', ws).neq('status', 'resolved'),
          supabase.from('status_events').select('id, user_id, kind, at, outside_geofence, note, photo_path, car_id, photos:status_event_photos(storage_path)').eq('workspace_id', ws).eq('work_date', today).order('at'),
        ])
      for (const r of results) if (r.error) throw r.error
      const [{ data: cars }, { data: checkins }, { data: shifts }, { data: fuel }, { data: insp }, { data: issues }, { data: statusEv }] = results
      // a körbefotózás kapcsolója frissen (a munkaterület-lista csak induláskor töltődik): kikapcsolva nincs „fotó hiányzik”
      const { data: rule } = await supabase.from('workspaces').select('require_inspection, inspection_required_from').eq('id', ws).maybeSingle()
      const photoNeeded = (checkedInAt: string) => inspectionRequiredFor(rule, checkedInAt)

      const carMap = new Map((cars ?? []).map((c) => [c.id, c]))
      const names = await resolveNames([...(checkins ?? []).map((c) => c.user_id), ...(shifts ?? []).flatMap((sh) => [sh.driver_id, sh.loader_id, sh.trainee_id]), ...(statusEv ?? []).map((a) => a.user_id)])
      // Jelzések a csoportba (megérkeztem / kiindultam / járat kész / hiba) — idő szerint
      const statusToday = (statusEv ?? []).map((a) => ({ id: a.id, name: names[a.user_id] ?? '?', kind: a.kind as StatusKind, at: a.at, outside: a.outside_geofence, note: a.note, photos: [...((a.photos as { storage_path: string | null }[] | null) ?? []).map((p) => p.storage_path), a.photo_path].filter((p): p is string => !!p), plate: a.car_id ? carMap.get(a.car_id)?.plate ?? null : null }))
      const inspCars = new Set((insp ?? []).map((i) => i.car_id))
      const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })

      // per-autó összesítés: ki ül rajta, nyitott hiba, mai ellenőrzés / tankolás
      const checkedCarIds = new Set((checkins ?? []).map((c) => c.car_id))
      const perCar = [...checkedCarIds].map((carId) => {
        // aki már kijelentkezett (vagy átült másik autóra), az halványan, az idővel
        const crew = (checkins ?? []).filter((c) => c.car_id === carId)
          .map((c) => `${names[c.user_id] ?? '?'}${c.checked_out_at ? ` (ki: ${hhmm(c.checked_out_at)})` : ''}`)
        const openIssues = (issues ?? []).filter((i) => i.car_id === carId).length
        const fueled = (fuel ?? []).some((f) => f.car_id === carId)
        const waived = (checkins ?? []).some((c) => c.car_id === carId && c.inspection_waived_at)
        const open = (checkins ?? []).some((c) => c.car_id === carId && !c.checked_out_at)
        // hiányzik-e a fotó: csak a nyitott becsekkolásnál, és csak ha a munkaterület kéri
        const photoMissing = !inspCars.has(carId) && !waived && (checkins ?? []).some((c) => c.car_id === carId && !c.checked_out_at && photoNeeded(c.checked_in_at))
        return { carId, car: carMap.get(carId), crew, openIssues, inspected: inspCars.has(carId), fueled, waived, open, photoMissing }
      })

      // figyelmeztetések
      const flags: { kind: string; text: string }[] = []
      for (const f of fuel ?? []) if (f.km_warning) flags.push({ kind: 'km', text: `Hibás km-óra: ${carMap.get(f.car_id)?.plate ?? '?'} (${f.odometer_km} km)` })
      // geofence: telephelyen kívüli be-/kijelentkezés (nem tiltott, csak jelzett)
      for (const c of checkins ?? []) {
        const who = `${names[c.user_id] ?? '?'} (${carMap.get(c.car_id)?.plate ?? '?'})`
        if (c.outside_geofence) flags.push({ kind: 'geo', text: `Telephelyen kívüli becsekkolás: ${who}` })
        if (c.out_outside_geofence) flags.push({ kind: 'geo', text: `Telephelyen kívüli kijelentkezés: ${who}` })
        if (c.manual_checkin) flags.push({ kind: 'manual', text: `Kézi becsekkolás (QR nélkül): ${who}` })
        // Engedélyt kért fotó nélkül, de azóta rendeződött (lefotózta / továbbengedték / kijelentkezett) — nyoma maradjon a napon
        if (c.inspection_help_requested_at) {
          const inspAt = (insp ?? []).filter((i) => i.car_id === c.car_id && i.created_at >= c.inspection_help_requested_at!).map((i) => i.created_at).sort()[0]
          const how = c.inspection_waived_at ? `továbbengedve ${hhmm(c.inspection_waived_at)}` : inspAt ? `utána lefotózta ${hhmm(inspAt)}` : c.checked_out_at ? 'kijelentkezett' : null
          if (how) flags.push({ kind: 'help', text: `Engedélyt kért fotó nélkül ${hhmm(c.inspection_help_requested_at)}: ${who} — ${how}` })
        }
      }
      // nem volt járatra osztva: megérkezéskor az app megkérdezte, melyik járatot viszi (a választás a beosztásba került)
      const { data: claims } = await supabase.from('route_claims').select('user_id, round, car_id, route_id, created_at').eq('workspace_id', ws).eq('work_date', today).order('created_at')
      if ((claims?.length ?? 0) > 0) {
        const { data: rn } = await supabase.from('route_names').select('id, code').eq('workspace_id', ws)
        const codeOf = new Map((rn ?? []).map((r) => [r.id, r.code]))
        const claimNames = await resolveNames(claims!.map((c) => c.user_id))
        for (const c of claims!) {
          const plate = c.car_id ? carMap.get(c.car_id)?.plate : null
          const what = c.route_id ? `a(z) ${codeOf.get(c.route_id) ?? '?'} járatot választotta` : 'nem választott járatot'
          flags.push({ kind: 'claim', text: `Nem volt járatra osztva: ${claimNames[c.user_id] ?? '?'}${plate ? ` (${plate})` : ''}, ${c.round}. kör. ${hhmm(c.created_at)}-kor ${what}` })
        }
      }
      // nyitott autó-hibák
      if ((issues?.length ?? 0) > 0) flags.push({ kind: 'issue', text: `Nyitott autó-hiba: ${issues!.length} db` })
      // beosztva de nincs becsekkolva
      // (a 2. kör ugyanazzal az emberrel nem jelzi kétszer)
      // EMBERENKÉNT nézzük: ha a rakodó becsekkolt, de a sofőr nem jött, a sofőr hiányzik — és aki a beosztottól
      // eltérő autóra csekkolt be, az megjelent (azt külön jelzés mutatja), nem hiányzó
      const checkedUsers = new Set((checkins ?? []).map((c) => c.user_id))
      const noshowSeen = new Set<string>()
      for (const sh of shifts ?? []) {
        const missing = [sh.driver_id, sh.loader_id, sh.trainee_id].filter((x): x is string => !!x && !checkedUsers.has(x))
        if (missing.length === 0) continue
        const who = missing.map((id) => names[id] ?? '?').join(' + ')
        const key = `${sh.car_id}|${who}`
        if (noshowSeen.has(key)) continue
        noshowSeen.add(key)
        flags.push({ kind: 'noshow', text: `Beosztva, de nincs becsekkolva: ${carMap.get(sh.car_id)?.plate ?? '?'}${who ? ` — ${who}` : ''}` })
      }
      // fotó nélküli (nem teljes) becsekkolások — a vezető engedheti tovább
      const pendingPhoto: PendingPhoto[] = (checkins ?? [])
        .filter((c) => !c.checked_out_at && !inspCars.has(c.car_id) && !c.inspection_waived_at && photoNeeded(c.checked_in_at))
        .map((c) => ({ checkinId: c.id, name: names[c.user_id] ?? '?', plate: carMap.get(c.car_id)?.plate ?? '?', checkedInAt: c.checked_in_at, helpAt: c.inspection_help_requested_at }))
        .sort((a, b) => (b.helpAt ? 1 : 0) - (a.helpAt ? 1 : 0) || a.checkedInAt.localeCompare(b.checkedInAt))
      // kötelező ellenőrzés hiányzik — EGY lekérdezéssel az összes autóra (nem autónként)
      const carsToCheck = rule?.require_inspection === false ? [] : [...checkedCarIds].filter((id) => !inspCars.has(id))
      if (carsToCheck.length > 0) {
        // LOG-30: a .limit(2000) a PostgREST 1000-es plafonján csonkult, és a régebben használt autók
        // kiestek — lapozva, az utolsó 120 napra (ennél régebbi „előző nap” úgyis kötelező ellenőrzést jelent)
        const prevCi = await fetchAll((f, t) => supabase
          .from('check_ins')
          .select('car_id, user_id, work_date')
          .in('car_id', carsToCheck)
          .lt('work_date', today).gte('work_date', addDays(today, -120))
          .order('work_date', { ascending: false }).order('id')
          .range(f, t))
        // Autónként a legutóbbi korábbi munkanap TELJES párosa — ugyanaz a szabály,
        // mint a becsekkolési kapunál (checkin.ts): csak új ember számít váltásnak
        const prevDateByCar = new Map<string, string>()
        const prevCrewByCar = new Map<string, Set<string>>()
        for (const p of prevCi ?? []) {
          if (!prevDateByCar.has(p.car_id)) prevDateByCar.set(p.car_id, p.work_date)
          if (prevDateByCar.get(p.car_id) === p.work_date) {
            if (!prevCrewByCar.has(p.car_id)) prevCrewByCar.set(p.car_id, new Set())
            prevCrewByCar.get(p.car_id)!.add(p.user_id)
          }
        }
        const day9 = Number(today.slice(8, 10)) === 9
        for (const carId of carsToCheck) {
          const todayCrew = (checkins ?? []).filter((c) => c.car_id === carId).map((c) => c.user_id)
          if (todayCrew.length === 0) continue
          const prevCrew = prevCrewByCar.get(carId)
          const newcomer = prevCrew != null && prevCrew.size > 0 && todayCrew.some((u) => !prevCrew.has(u))
          const required = day9 || newcomer
          if (required) flags.push({ kind: 'insp', text: `Hiányzó kötelező ellenőrzés: ${carMap.get(carId)?.plate ?? '?'}` })
        }
      }

      return {
        perCar, flags, pendingPhoto, statusToday,
        crews: perCar.length, openIssues: issues?.length ?? 0, fuelToday: fuel?.length ?? 0, inspToday: inspCars.size,
        lastCheckin: (checkins ?? []).map((c) => c.checked_in_at).sort().slice(-1)[0] ?? null,
      }
    },
  })

  return (
    <div className="stack">
      <h2>Áttekintés — {currentWorkspace?.name}</h2>
      <HelpSessionsCard />
      <CrewConflictsCard />
      {data && <PhotoPendingCard items={data.pendingPhoto} />}
      <RouteProgressCard />
      {isLoading && <><Skeleton rows={2} /><Skeleton rows={3} /></>}
      {loadError && <div className="alert error">Az áttekintés nem töltődött be: {errMsg(loadError, 'ismeretlen hiba')} — a lenti adatok elavultak lehetnek.</div>}
      {data && (
        <>
          <div className="card primary">
            <div className="grid-2">
              <Stat label="Aktív párosok ma" value={String(data.crews)} />
              <Stat label="Nyitott autó-hiba" value={String(data.openIssues)} tone={data.openIssues > 0 ? 'warning' : undefined} />
              <Stat label="Mai ellenőrzés" value={String(data.inspToday)} tone={data.inspToday > 0 ? 'success' : undefined} />
              <Stat label="Mai tankolás" value={String(data.fuelToday)} />
            </div>
          </div>

          {data.flags.length > 0 && (
            <div className="card stack" style={{ borderColor: 'var(--warning)', gap: 10 }}>
              <div className="card-title" style={{ margin: 0 }}><Icon name="alert-triangle" style={{ color: 'var(--warning)' }} />Figyelmeztetések ({data.flags.length})</div>
              {data.flags.map((f, i) => {
                const meta = FLAG_META[f.kind] ?? { icon: 'alert-circle' as IconName }
                const row = (
                  <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <Icon name={meta.icon} size={18} style={{ color: 'var(--warning)', marginTop: 1 }} />
                    <span className="small" style={{ flex: 1 }}>{f.text}</span>
                    {meta.to && <Icon name="chevron-right" size={16} className="muted" />}
                  </div>
                )
                return meta.to
                  ? <Link key={i} to={meta.to} style={{ textDecoration: 'none', color: 'inherit' }}>{row}</Link>
                  : <div key={i}>{row}</div>
              })}
            </div>
          )}

          {data.statusToday.length > 0 && (
            <div className="card stack" style={{ gap: 6 }}>
              <div className="card-title" style={{ margin: 0 }}><Icon name="send" />Mai jelzések ({data.statusToday.length})</div>
              {data.statusToday.filter((a) => a.kind === 'issue').map((a) => (
                <div key={a.id} className="row" style={{ gap: 10, alignItems: 'flex-start', borderLeft: '3px solid var(--danger)', paddingLeft: 10 }}>
                  {a.photos.length > 0 && (
                    <div className="row" style={{ gap: 4, flexShrink: 0, flexWrap: 'wrap', maxWidth: 160 }}>
                      {a.photos.map((p) => <div key={p} style={{ width: 72 }}><PhotoThumb path={p} /></div>)}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="small" style={{ fontWeight: 800 }}><Icon name="alert-triangle" size={14} style={{ color: 'var(--danger)', verticalAlign: -2 }} /> Hiba — {a.name}{a.plate ? ` (${a.plate})` : ''} · {new Date(a.at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}</div>
                    <div className="small">{a.note || '(nincs leírás)'}</div>
                  </div>
                </div>
              ))}
              <div className="grid-2" style={{ gap: 4 }}>
                {data.statusToday.filter((a) => a.kind !== 'issue').map((a) => (
                  <div key={a.id} className="between" style={{ gap: 6 }}>
                    <span className="tiny row" style={{ gap: 4, minWidth: 0 }}>
                      <Icon name={STATUS_META[a.kind].icon} size={13} style={{ color: STATUS_META[a.kind].color, flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name} · {STATUS_META[a.kind].label.toLowerCase()}</span>
                    </span>
                    <span className="tiny num" style={{ flexShrink: 0 }}>{new Date(a.at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}{a.outside ? ' ⚠' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card stack">
            <div className="card-title" style={{ margin: 0 }}><Icon name="truck" />Ma az utakon</div>
            {data.perCar.length === 0 && (
              <div className="empty" style={{ padding: '20px 8px' }}>
                <span className="ico"><Icon name="truck" size={32} /></span>
                <span className="small">Ma még senki nem csekkolt be.</span>
              </div>
            )}
            {data.perCar.map((c) => (
              <div key={c.carId} className="stack" style={{ gap: 4 }}>
                <div className="between" style={{ gap: 8 }}>
                  <div className="num" style={{ fontSize: 16 }}>{c.car?.plate ?? '?'}</div>
                  {c.car?.label && <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.car.label}</span>}
                </div>
                {/* a nevek teljes szélességben, a jelvények alattuk — telefonon egymás mellett a név levágódott */}
                <div className="small">{c.crew.join(' + ') || '—'}</div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {c.openIssues > 0 && <Link to="/hibak" className="badge warning" style={{ textDecoration: 'none' }}><Icon name="wrench" size={12} />{c.openIssues} hiba</Link>}
                  {c.inspected && <span className="badge success"><Icon name="camera" size={12} />ellenőrizve</span>}
                  {!c.inspected && c.waived && <span className="badge primary"><Icon name="shield-check" size={12} />fotó nélkül (engedéllyel)</span>}
                  {c.photoMissing && <span className="badge warning"><Icon name="camera" size={12} />fotó hiányzik</span>}
                  {c.fueled && <span className="badge"><Icon name="fuel" size={12} />tankolt</span>}
                  {c.openIssues === 0 && !c.inspected && !c.fueled && !c.open && <span className="tiny muted">nincs mai esemény</span>}
                </div>
              </div>
            ))}
          </div>

          {/* A beállítások (körbefotózás, telephely, hiba-sablonok) külön oldalon vannak — itt csak az, ami éppen történik */}
          <Link to="/beallitasok" className="tiny muted row" style={{ gap: 4, justifyContent: 'center', textDecoration: 'none' }}><Icon name="wrench" size={14} />Beállítások: körbefotózás, telephely, hiba-sablonok <Icon name="chevron-right" size={14} /></Link>

          {data.lastCheckin && (
            <div className="tiny muted row" style={{ justifyContent: 'center', gap: 6 }}>
              <Icon name="clock" size={14} />Utolsó becsekkolás ma {new Date(data.lastCheckin).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })} · élő frissítés
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warning' | 'success' }) {
  const color = tone === 'warning' ? 'var(--warning)' : tone === 'success' ? 'var(--success)' : 'var(--text)'
  return (
    <div>
      <div className="tiny muted">{label}</div>
      <div className="num num-lg" style={{ color }}>{value}</div>
    </div>
  )
}
