import { useEffect, lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { useToday, type TodayState } from '../hooks/useToday'
import { inspectionPending } from '../lib/inspectionRule'
import { useCars } from '../hooks/useCars'
import { useCarCategories } from '../hooks/useCarCategories'
import { groupByCategory, crewSizeFor } from '../lib/calendar'
import ConfirmButton from '../components/ConfirmButton'
import WaiverRequest from '../components/WaiverRequest'
import ParkCarButton from '../components/ParkCarButton'
import Icon from '../components/Icon'
import Skeleton from '../components/Skeleton'
import { parseCarQr } from '../lib/qr'
import { resolveCarByToken, checkInspectionRequirement, getCrewForDay, traineeScheduled, type Car, type CrewMember, type InspectionRequirement, carFitsPlan, filterCarsByPlan, planCategoryError } from '../lib/checkin'
import { getCurrentPosition, isOutsideGeofence } from '../lib/geo'
import { submitNow } from '../lib/outbox'
import { supabase } from '../lib/supabase'
import { formatHours } from '../lib/labels'
import { errMsg } from '../lib/errors'
import { toast } from '../lib/toast'
import { TEST_MODE } from '../lib/testMode'
import { workDayISO } from '../lib/workDay'

// A QR-olvasó könyvtár nagy (~300 kB) — csak a beolvasás indításakor töltődik
const QrScanner = lazy(() => import('../components/QrScanner'))

export default function Scan() {
  const { profile } = useAuth()
  const { currentWorkspaceId, currentWorkspace } = useWorkspace()
  const { data: today, isLoading } = useToday()
  const qc = useQueryClient()
  const navigate = useNavigate()

  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [inspection, setInspection] = useState<InspectionRequirement | null>(null)

  // Napközbeni autócsere: a beolvasott új autó + a kötelező ok
  // (conflict: a "tele autó" figyelmeztetést már elfogadta — a csere után is jelöljük)
  const [pendingSwitch, setPendingSwitch] = useState<{ car: Car; manual: boolean; conflict: boolean; prev: { id: string; car_id: string } } | null>(null)
  // Lezárt nap után ugyanazt az autót beolvasva: csak megerősítéssel nyílik újra (a kijelentkezés ideje elveszne)
  const [pendingReopen, setPendingReopen] = useState<{ car: Car; checkinId: string } | null>(null)
  // "Tele" autó: ma már annyian vannak rajta nyitott becsekkolással, ahány fős
  // (Box = 1). Rákérdezünk — ha mégis, a vezetők jelzést kapnak.
  const [pendingConflict, setPendingConflict] = useState<{ car: Car; manual: boolean; others: CrewMember[]; capacity: number } | null>(null)
  // Nem a beosztás szerinti autó: figyelmeztetünk, és csak megerősítéssel engedjük
  const [pendingMismatch, setPendingMismatch] = useState<{ car: Car; manual: boolean } | null>(null)
  // Kézi becsekkolás (sérült matrica / tiltott kamera): autó a listából
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCarId, setManualCarId] = useState('')
  const { data: cars } = useCars(true)
  const { data: categories } = useCarCategories()
  const [switchReason, setSwitchReason] = useState('Műszaki hiba')
  const [switchNote, setSwitchNote] = useState('')

  async function handleScan(text: string) {
    setScanning(false)
    setError(null)
    const token = parseCarQr(text)
    if (!token) {
      setError('Ismeretlen QR-kód. Az autó QR-kódját olvasd be.')
      return
    }
    if (!currentWorkspaceId || !profile) return
    setBusy(true)
    try {
      const car = await resolveCarByToken(token, currentWorkspaceId)
      if (!car) {
        setError('Ehhez a QR-kódhoz nem tartozik autó ezen a munkaterületen.')
        setBusy(false)
        return
      }
      await startCheckIn(car, false)
    } catch (e) {
      const msg = errMsg(e, 'Hiba')
      setError(msg.includes('duplicate') ? 'Ma már becsekkoltál erre az autóra.' : msg)
    } finally {
      setBusy(false)
    }
  }

  // Közös belépési pont QR-ből és kézi választásból.
  // 1) Tele az autó? (annyi nyitott becsekkolás, ahány fős — Box: 1) → rákérdezünk.
  // 2) Ma már egy MÁSIK autóra vagy becsekkolva és nem jelentkeztél ki → az
  //    autócsere okát kérjük. Egyébként azonnal becsekkolunk.
  async function startCheckIn(car: Car, manual: boolean, ignoreMismatch = false) {
    // -1) Box-ra beosztva csak Box-autó, XL-re csak XL — ez nem felülírható, a beosztást a vezető írja át
    if (today?.planned?.isBox != null && !carFitsPlan(car.category_id, categories, today.planned.isBox)) {
      setError(planCategoryError(car.plate, today.planned.isBox))
      return
    }
    // 0) Nem erre az autóra van ma beosztva → figyelmeztetés (a cserét a beosztás nem tiltja, de ne véletlenül legyen)
    if (!ignoreMismatch && today?.planned && today.planned.plate !== car.plate) {
      setPendingMismatch({ car, manual })
      return
    }
    let others: CrewMember[] = []
    try {
      others = (await getCrewForDay(car.id, workDayISO(), true)).filter((c) => c.user_id !== profile?.id)
    } catch { /* offline: nem tudjuk ellenőrizni — a flush után az Áttekintés jelzi */ }
    // betanulóval az autón eggyel többen lehetnek
    let trainee = false
    try { trainee = await traineeScheduled(car.id, workDayISO()) } catch { /* offline: betanuló nélkül számolunk */ }
    const capacity = crewSizeFor(cars, categories, car.id) + (trainee ? 1 : 0)
    if (others.length >= capacity) {
      setPendingConflict({ car, manual, others, capacity })
      return
    }
    await continueCheckIn(car, manual, false)
  }

  async function continueCheckIn(car: Car, manual: boolean, conflict: boolean) {
    // LOG-17: a nyitott becsekkolás a SZERVERRŐL — a cache egy másik fül/eszköz becsekkolása után
    // elavult lehet, és két nyitott sor maradna (csere-ok nélkül); offline a cache marad
    let openCi: { id: string; car_id: string } | null = today?.checkin && !today.checkin.checked_out_at ? today.checkin : null
    if (profile) {
      try {
        const { data, error } = await supabase.from('check_ins').select('id, car_id')
          .eq('user_id', profile.id).eq('work_date', workDayISO()).is('checked_out_at', null)
          .order('checked_in_at', { ascending: false }).limit(1).maybeSingle()
        if (!error) openCi = data ?? null
      } catch { /* offline */ }
    }
    if (openCi && openCi.car_id !== car.id) {
      setPendingSwitch({ car, manual, conflict, prev: openCi })
      return
    }
    const closed = today?.checkin && today.checkin.checked_out_at && today.checkin.car_id === car.id ? today.checkin : null
    if (closed) { setPendingReopen({ car, checkinId: closed.id }); return }
    await doCheckIn(car, null, null, null, manual, conflict)
  }

  // „Mégis erre az autóra” a beosztástól eltérő autónál — a többi ellenőrzés (tele autó, csere) ezután jön
  async function proceedMismatch() {
    if (!pendingMismatch) return
    const { car, manual } = pendingMismatch
    setBusy(true)
    setError(null)
    try {
      setPendingMismatch(null)
      await startCheckIn(car, manual, true)
    } catch (e) {
      const msg = errMsg(e, 'Hiba')
      setError(msg.includes('duplicate') ? 'Ma már becsekkoltál erre az autóra.' : msg)
    } finally {
      setBusy(false)
    }
  }

  // "Mégis erre az autóra" — a figyelmeztetés ellenére, jelöléssel
  async function proceedConflict() {
    if (!pendingConflict) return
    const { car, manual } = pendingConflict
    setBusy(true)
    setError(null)
    try {
      await continueCheckIn(car, manual, true)
      setPendingConflict(null)
    } catch (e) {
      const msg = errMsg(e, 'Hiba')
      setError(msg.includes('duplicate') ? 'Ma már becsekkoltál erre az autóra.' : msg)
    } finally {
      setBusy(false)
    }
  }

  async function manualCheckIn() {
    const car = cars?.find((c) => c.id === manualCarId)
    if (!car) return
    setError(null)
    setBusy(true)
    try {
      await startCheckIn(car, true)
      setManualOpen(false)
      setManualCarId('')
    } catch (e) {
      const msg = errMsg(e, 'Hiba')
      setError(msg.includes('duplicate') ? 'Ma már becsekkoltál erre az autóra.' : msg)
    } finally {
      setBusy(false)
    }
  }

  // Becsekkolás (normál vagy autócsere). Csere esetén a régi becsekkolást
  // lezárjuk, az újba pedig bekerül az ok és az előző autó.
  // manual: QR nélkül, listából választva — a vezetők jelzést kapnak róla.
  // conflict: tele autóra, a figyelmeztetés ellenére — a vezetők pusht kapnak.
  async function doCheckIn(car: Car, reason: string | null, prevCarId: string | null, prevCheckinId: string | null, manual = false, conflict = false) {
    if (!currentWorkspaceId || !profile) return
    // a becsekkolás a futár MUNKANAPJÁRA szól: este 18:00-tól a holnapi napra (az esti 1. kör a reggel napjához tartozik)
    const date = workDayISO()
    const gps = await getCurrentPosition()
    // a követelmény (sofőrváltás, 9-e) csak tájékoztató — a fotókaput külön kényszeríti a rendszer; offline nem akadály
    let req: InspectionRequirement = { required: false, reasons: [] }
    try { req = await checkInspectionRequirement(car.id, profile.id, date) } catch { /* offline: a becsekkolás sorba áll */ }

    // Geofence: bárhol enged, de jelzi a vezetőknek, ha nem a telephelyen történt
    const outside = currentWorkspace ? isOutsideGeofence(gps, currentWorkspace) : false

    // Ha MA már volt becsekkolás erre az autóra (visszaülés cserénél: A→B→A),
    // az egyedi (autó, ember, nap) kulcs miatt nem szúrhatunk be új sort —
    // a meglévőt nyitjuk újra.
    let existingId: string | null = null
    try {
      const { data: existing } = await supabase.from('check_ins').select('id')
        .eq('car_id', car.id).eq('user_id', profile.id).eq('work_date', date)
        .maybeSingle()
      existingId = existing?.id ?? null
    } catch { /* offline: az insert-ág megy, ütközésnél a flush jelez */ }

    if (existingId) {
      await submitNow({
        id: crypto.randomUUID(),
        table: 'check_ins',
        op: 'update',
        match: { id: existingId },
        label: `Visszaülés – ${car.plate}`,
        values: {
          checked_out_at: null,
          switch_reason: reason,
          prev_car_id: prevCarId,
          manual_checkin: manual,
          crew_conflict: conflict,
        },
      })
    } else {
      const id = crypto.randomUUID()
      await submitNow({
        id,
        table: 'check_ins',
        op: 'insert',
        label: `Becsekkolás – ${car.plate}`,
        values: {
          id,
          workspace_id: currentWorkspaceId,
          car_id: car.id,
          user_id: profile.id,
          work_date: date,
          checked_in_at: new Date().toISOString(),
          gps_lat: gps.lat,
          gps_lng: gps.lng,
          outside_geofence: outside,
          switch_reason: reason,
          prev_car_id: prevCarId,
          manual_checkin: manual,
          crew_conflict: conflict,
        },
      })
    }

    // Az előző autót csak az új becsekkolás sikeres rögzítése UTÁN zárjuk le —
    // ha az új mentés elhasal, ne maradjon a munkatárs "sehova sem" becsekkolva.
    if (prevCheckinId) {
      await submitNow({
        id: crypto.randomUUID(),
        table: 'check_ins',
        op: 'update',
        match: { id: prevCheckinId },
        label: 'Autócsere — előző autó lezárása',
        values: {
          checked_out_at: new Date().toISOString(),
          out_gps_lat: gps.lat,
          out_gps_lng: gps.lng,
          out_outside_geofence: outside,
        },
      })
    }
    setInspection(req)
    // Nem a beosztás szerinti autó: a mai beosztás (járat, haladás) átkerül erre az autóra —
    // ha a cél autón már van beosztás abban a körben, nem mozgatjuk, a vezetők pusht kapnak
    if (today?.planned && today.planned.plate !== car.plate) {
      try {
        const { data, error } = await supabase.rpc('follow_shift_to_car', { p_car_id: car.id })
        if (error) throw error
        const r = (data ?? {}) as { moved?: string[]; conflicts?: string[] }
        if (r.moved?.length) toast.success('A járatod átkerült erre az autóra: ' + r.moved.join(' · '))
        if (r.conflicts?.length) toast.info('A járat nem került át (ezen az autón már van beosztás) — a vezetők jelzést kaptak.')
        await Promise.all([['my-routes-today'], ['route-stops'], ['route-runs'], ['route-progress'], ['shifts']].map((k) => qc.invalidateQueries({ queryKey: k })))
      } catch (e) {
        toast.info('A járat átrendezése nem sikerült (' + errMsg(e, 'hálózat') + ') — a vezetők a beosztásban rendezik.')
      }
    }
    await qc.invalidateQueries({ queryKey: ['today'] })
    // Kikapcsolt körbefotózásnál (admin állítja) a becsekkolással kész: egyből a kezdőlapra, a nap következő lépéséhez.
    // A frissen betöltött állapotból döntünk; ha az nem érhető el (pl. nincs térerő), marad a fotózás, mint eddig.
    const fresh = qc.getQueriesData<TodayState>({ queryKey: ['today'] }).map(([, d]) => d).find((d) => d?.date === date && d.checkin?.car_id === car.id)
    if ((fresh ?? today)?.inspectionRequired === false) { navigate('/'); return }
    // Beolvasás után egyből a fotók: az ellenőrzés oldal mutatja az autót + időt,
    // és sorban viszi végig a nézeteken (körbe az autón, végül a fülke)
    navigate('/ellenorzes', { state: { fromCheckin: true } })
  }

  // A lezárt nap újranyitása ugyanarra az autóra: csak a kijelentkezés törlődik, a többi mező marad
  async function confirmReopen() {
    if (!pendingReopen || !currentWorkspaceId) return
    setBusy(true); setError(null)
    try {
      await submitNow({
        id: crypto.randomUUID(), table: 'check_ins', op: 'update', match: { id: pendingReopen.checkinId },
        label: `Nap újranyitása – ${pendingReopen.car.plate}`,
        values: { checked_out_at: null, out_gps_lat: null, out_gps_lng: null, out_outside_geofence: false },
      })
      setPendingReopen(null)
      await qc.invalidateQueries({ queryKey: ['today'] })
      navigate('/', { replace: true })
    } catch (e) {
      setError(errMsg(e, 'Az újranyitás nem sikerült'))
    } finally { setBusy(false) }
  }

  // Autócsere megerősítése a megadott okkal
  async function confirmSwitch() {
    if (!pendingSwitch) return
    setBusy(true)
    setError(null)
    try {
      const reason = switchNote.trim() ? `${switchReason}: ${switchNote.trim()}` : switchReason
      await doCheckIn(pendingSwitch.car, reason, pendingSwitch.prev.car_id, pendingSwitch.prev.id, pendingSwitch.manual, pendingSwitch.conflict)
      setPendingSwitch(null)
      setSwitchNote('')
    } catch (e) {
      const msg = errMsg(e, 'Hiba az autócsere mentésénél')
      setError(msg.includes('duplicate') ? 'Erre az autóra ma már volt becsekkolásod — húzd le az oldalt a frissítéshez.' : msg)
    } finally {
      setBusy(false)
    }
  }

  const checkedIn = !!today?.checkin

  // Kézi autóválasztás panel — becsekkolásnál és napközbeni cserénél is ugyanaz
  // a beosztott autó előre kiválasztva — a futárnak csak megerősítenie kell
  useEffect(() => {
    if (!manualOpen || manualCarId || checkedIn) return
    const c = (cars ?? []).find((x) => x.plate === today?.planned?.plate)
    if (c) setManualCarId(c.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualOpen])

  // FONTOS: ez a korai visszatérés csak az összes hook UTÁN állhat (különben a QR-olvasó megnyitása összeomlasztja az oldalt)
  if (scanning) {
    return (
      <Suspense fallback={<div className="camera-overlay"><div className="camera-body"><div className="spinner" /></div></div>}>
        <QrScanner onResult={handleScan} onCancel={() => setScanning(false)} />
      </Suspense>
    )
  }

  const manualPanel = (
    <div className="stack" style={checkedIn ? undefined : { borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <div className="tiny muted">
        {checkedIn
          ? 'Válaszd ki az új autót — a csere okát a következő lépésben kérjük.'
          : 'Ha nem megy a QR, válaszd ki az autót. A beosztott autó előre ki van választva.'}
      </div>
      <div className="field">
        <label>Autó</label>
        <select className="select" value={manualCarId} onChange={(e) => setManualCarId(e.target.value)}>
          <option value="">— válassz —</option>
          {groupByCategory(filterCarsByPlan((cars ?? []).filter((c) => !checkedIn || c.id !== today?.car?.id), categories, today?.planned?.isBox), categories).map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.cars.map((c) => <option key={c.id} value={c.id}>{c.plate}{c.label ? ` · ${c.label}` : ''}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="btn-grid">
        <button className="btn ghost sm" type="button" onClick={() => { setManualOpen(false); setManualCarId('') }}>Mégse</button>
        {/* Becsekkolásnál egy koppintás elég (az autó már ki van választva); napközbeni autóváltásnál marad a megerősítés */}
        {checkedIn ? (
          <ConfirmButton className="btn sm" confirmLabel="Igen, erre váltok" disabled={!manualCarId || busy} onConfirm={() => void manualCheckIn()}>
            {busy ? 'Feldolgozás…' : 'Váltás erre az autóra'}
          </ConfirmButton>
        ) : (
          <button type="button" className="btn sm" disabled={!manualCarId || busy} onClick={() => void manualCheckIn()}>
            {busy ? 'Feldolgozás…' : 'Becsekkolás kézzel'}
          </button>
        )}
      </div>
    </div>
  )
  // Mai eseményeknél elég az óra:perc — a dátum csak zaj
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })
  // A mai autó létszáma és akik most rajta vannak (nem jelentkeztek ki)
  const capacity = (today?.car?.category?.crew_size === 1 ? 1 : 2) + (today?.traineeOnCar ? 1 : 0)
  const openCrewCount = (today?.crew ?? []).filter((c) => !c.checked_out_at).length

  return (
    <div className="stack">
      <h2>Becsekkolás</h2>

      {isLoading && <Skeleton rows={4} />}

      {!isLoading && checkedIn && today?.car && (
        <div className="card stack primary" style={{ borderColor: 'var(--success)' }}>
          <div className="between">
            <span className="badge success"><Icon name="check" />Ma becsekkolva</span>
            <span className="small muted">{hhmm(today.checkin!.checked_in_at)}</span>
          </div>
          <div>
            <div className="muted small">Autó</div>
            <div className="num num-xl">{today.car.plate}</div>
            {today.car.label && <div className="muted small">{today.car.label}</div>}
          </div>
          <div className="divider" />
          <div>
            {/* Box (1 fős) autón nincs társ — a régi cache-ben nincs category, akkor párost mutatunk */}
            <div className="muted small" style={{ marginBottom: 6 }}>
              {today.car.category?.crew_size === 1 ? 'Ma az autón' : 'Mai páros'}
            </div>
            <div className="list">
              {today.crew.map((c) => (
                <div key={c.user_id} className="row between" style={{ opacity: c.checked_out_at ? 0.6 : 1 }}>
                  <span className="row" style={{ gap: 6 }}><Icon name="user" size={16} className="muted" />{c.full_name ?? 'Ismeretlen'} {c.user_id === profile?.id && <span className="tiny muted">(te)</span>}</span>
                  <span className="small muted">{hhmm(c.checked_in_at)}{c.checked_out_at ? ` – ${hhmm(c.checked_out_at)}` : ''}</span>
                </div>
              ))}
              {/* Nyitott becsekkolások a létszám fölött — a vezetők már jelzést kaptak */}
              {openCrewCount > capacity ? (
                <div className="tiny" style={{ color: 'var(--danger)', fontWeight: 700 }}>
                  <Icon name="alert-triangle" size={14} /> Túl sokan az autón ({openCrewCount} fő, {capacity} fős autó) — a vezetők jelzést kaptak. Aki nem ezen dolgozik, váltson autót, vagy zárja le a napját (Autó lerakva).
                </div>
              ) : capacity > 1 && openCrewCount < 2 && <div className="tiny muted">A társ még nem csekkolt be.</div>}
            </div>
          </div>
          <div className="divider" />
          {today.checkin!.checked_out_at ? (
            <div className="between">
              <span className="badge success"><Icon name="flag" />Autó lerakva · nap lezárva</span>
              <span className="small">
                {hhmm(today.checkin!.checked_out_at)} ·{' '}
                {formatHours(new Date(today.checkin!.checked_out_at).getTime() - new Date(today.checkin!.checked_in_at).getTime())}
              </span>
            </div>
          ) : inspectionPending(today) ? (
            // A becsekkolás fotók nélkül nem teljes — a napot sem lehet lezárni
            <div className="stack" style={{ gap: 8 }}>
              <div className="alert warning row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <Icon name="camera" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>A becsekkolás még nem teljes: hiányzik az autó körbefotózása. Fotó nélkül csak a vezető engedhet tovább.</span>
              </div>
              <button className="btn" onClick={() => navigate('/ellenorzes')}><Icon name="camera" />Fotózás indítása</button>
              <WaiverRequest checkinId={today.checkin!.id} requestedAt={today.checkin!.inspection_help_requested_at} />
            </div>
          ) : (
            <>
              {today.checkin!.inspection_waived_at && !today.inspectionDone && (
                <div className="tiny muted row" style={{ gap: 6 }}><Icon name="shield-check" size={14} />Vezetői engedéllyel fotó nélkül továbbengedve ({hhmm(today.checkin!.inspection_waived_at)})</div>
              )}
              {/* Nap vége: elszámolás után „Autó lerakva” (elektromosnál töltőre téve) — nincs külön kijelentkezés */}
              <ParkCarButton className="btn secondary" />
            </>
          )}
        </div>
      )}

      {inspection?.required && today?.inspectionRequired !== false && (
        <div className="card stack" style={{ borderColor: 'var(--warning)' }}>
          <div className="row"><Icon name="camera" size={24} style={{ color: 'var(--warning)' }} /><strong>Kötelező autó-ellenőrző fotó</strong></div>
          <p className="small muted">
            {inspection.reasons.includes('driver_change') && (inspection.lastDriverName ? `Utoljára ${inspection.lastDriverName} ült az autóban. ` : 'Utoljára más ült az autóban. ')}
            Készíts ellenőrző fotókat (körbe az autón + fülke).
          </p>
          <button className="btn" onClick={() => navigate('/ellenorzes')}><Icon name="camera" />Ellenőrzés indítása</button>
        </div>
      )}

      {pendingReopen && (
        <div className="card stack" style={{ borderColor: 'var(--warning)' }}>
          <div className="card-title" style={{ margin: 0 }}><Icon name="alert-triangle" />Ma már kijelentkeztél erről az autóról</div>
          <p className="small" style={{ margin: 0 }}>{pendingReopen.car.plate}: a mai nap le van zárva. Újranyitod? A kijelentkezés ideje törlődik, és a nap végén újra ki kell jelentkezned.</p>
          <div className="btn-grid">
            <button className="btn secondary sm" disabled={busy} onClick={() => setPendingReopen(null)}>Mégse</button>
            <button className="btn sm" disabled={busy} onClick={() => void confirmReopen()}><Icon name="play" />Igen, újranyitom</button>
          </div>
        </div>
      )}

      {pendingSwitch && (
        <div className="card stack" style={{ borderColor: 'var(--warning)' }}>
          <div className="row"><Icon name="repeat" size={24} style={{ color: 'var(--warning)' }} /><strong>Autócsere: {today?.car?.plate} → {pendingSwitch.car.plate}</strong></div>
          <p className="small muted" style={{ margin: 0 }}>
            Ma már a(z) {today?.car?.plate} autóra vagy becsekkolva. Add meg, miért váltasz — az előző autót lezárjuk, és a vezetők értesítést kapnak.
          </p>
          <div className="field">
            <label>Ok</label>
            <select className="select" value={switchReason} onChange={(e) => setSwitchReason(e.target.value)}>
              <option>Műszaki hiba</option>
              <option>Baleset</option>
              <option>Vezetői utasítás</option>
              <option>Egyéb</option>
            </select>
          </div>
          <div className="field">
            <label>Megjegyzés (opcionális)</label>
            <input className="input" value={switchNote} onChange={(e) => setSwitchNote(e.target.value)} placeholder="pl. nem indul, hűtő hibás…" />
          </div>
          <div className="btn-grid">
            <button className="btn" disabled={busy} onClick={() => void confirmSwitch()}>
              <Icon name="repeat" />{busy ? 'Mentés…' : 'Csere megerősítése'}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => { setPendingSwitch(null); setSwitchNote('') }}>Mégse</button>
          </div>
        </div>
      )}

      {pendingMismatch && (
        <div className="card stack" style={{ borderColor: 'var(--warning)' }}>
          <div className="row"><Icon name="alert-triangle" size={24} style={{ color: 'var(--warning)' }} /><strong>Nem erre az autóra vagy beosztva</strong></div>
          <p className="small" style={{ margin: 0 }}>
            A mai beosztásod: <strong className="num">{today?.planned?.plate}</strong>{today?.planned?.routeCode ? ` (${today.planned.routeCode} járat)` : ''}.
            Ezt olvastad be: <strong className="num">{pendingMismatch.car.plate}</strong>{pendingMismatch.car.label ? ` · ${pendingMismatch.car.label}` : ''}.
          </p>
          <p className="tiny muted" style={{ margin: 0 }}>Ha tévedés, olvasd be a beosztott autót. Ha a vezető mást mondott, mehetsz erre — a beosztás nem változik, a vezetők az Áttekintésben látják az eltérést.</p>
          <div className="btn-grid">
            <button className="btn ghost" disabled={busy} onClick={() => setPendingMismatch(null)}>Mégse</button>
            {/* ez a kártya maga a megerősítés — egy koppintás elég */}
            <button type="button" className="btn danger-outline" disabled={busy} onClick={() => void proceedMismatch()}>
              {busy ? 'Feldolgozás…' : 'Mégis erre az autóra'}
            </button>
          </div>
        </div>
      )}

      {pendingConflict && (
        <div className="card stack" style={{ borderColor: 'var(--danger)' }}>
          <div className="row"><Icon name="users" size={24} style={{ color: 'var(--danger)' }} /><strong>Ezen az autón már van valaki: {pendingConflict.car.plate}</strong></div>
          <p className="small muted" style={{ margin: 0 }}>
            {pendingConflict.capacity === 1
              ? '1 fős (Box) autó — egyszerre egy ember dolgozhat rajta.'
              : `${pendingConflict.capacity} fős autó — a létszám már megvan.`}
            {' '}Ma becsekkolva, és még az autón:
          </p>
          <div className="list">
            {pendingConflict.others.map((o) => (
              <div key={o.user_id} className="row between">
                <span className="row" style={{ gap: 6 }}><Icon name="user" size={16} className="muted" />{o.full_name ?? 'Ismeretlen'}</span>
                <span className="small muted">{hhmm(o.checked_in_at)}</span>
              </div>
            ))}
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>
            Ha ő már másik autóra ült át, előbb neki kell átváltania vagy kijelentkeznie. Ha mégis erre az autóra csekkolsz, a vezetők azonnal jelzést kapnak, és nekik kell rendezniük.
          </p>
          <div className="btn-grid">
            <button className="btn ghost" disabled={busy} onClick={() => setPendingConflict(null)}>Mégse</button>
            {/* ez a kártya maga a megerősítés — egy koppintás elég */}
            <button type="button" className="btn danger-outline" disabled={busy} onClick={() => void proceedConflict()}>
              {busy ? 'Feldolgozás…' : 'Mégis erre az autóra'}
            </button>
          </div>
        </div>
      )}

      {error && <div className="alert error">{error}</div>}

      {!checkedIn && !isLoading && !pendingConflict && !pendingMismatch && (
        <div className="card stack primary">
          <p className="muted small">Olvasd be az autó QR-kódját a nap kezdéséhez. A beolvasás rögzíti a ledolgozott napot (idő + GPS).</p>
          <button className="btn" onClick={() => { setError(null); setScanning(true) }} disabled={busy || !cars}>
            <Icon name="qr-code" />{busy ? 'Feldolgozás…' : !cars ? 'Autók betöltése…' : 'QR beolvasása'}
          </button>
          {/* TESZTMÓD (csak a gépen): a beosztott autó QR-kódja „beolvasva” — a böngésző-panelben nincs kamera */}
          {import.meta.env.DEV && TEST_MODE && (() => {
            const planned = (cars ?? []).find((c) => c.plate === today?.planned?.plate)
            return (
              <button className="btn ghost sm" type="button" style={{ borderColor: '#f59e0b', color: '#f59e0b' }} disabled={busy || !planned}
                onClick={() => {
                  if (!planned) return
                  setError(null); setBusy(true)
                  void startCheckIn(planned, false).catch((e) => setError(errMsg(e, 'Hiba'))).finally(() => setBusy(false))
                }}>
                {planned ? `Teszt: QR beolvasva — ${planned.plate}` : 'Teszt: nincs mára beosztott autó (indítsd újra a tesztnapot)'}
              </button>
            )
          })()}
          {!manualOpen && (
            <button className="btn ghost sm" type="button" onClick={() => { setError(null); setManualOpen(true) }} disabled={busy}>
              Nem megy a beolvasás? Kézi választás
            </button>
          )}
          {manualOpen && manualPanel}
        </div>
      )}

      {checkedIn && !pendingSwitch && !pendingConflict && !pendingMismatch && (
        <div className="stack">
          <button className="btn secondary" onClick={() => { setError(null); setScanning(true) }} disabled={busy}>
            <Icon name="qr-code" />Másik autó beolvasása
          </button>
          {/* Autócsere kézi választással is — ha az új autó matricája sérült */}
          {!manualOpen && (
            <button className="btn ghost sm" type="button" onClick={() => { setError(null); setManualOpen(true) }} disabled={busy}>
              Nem megy a beolvasás? Másik autó kézi választása
            </button>
          )}
          {manualOpen && <div className="card">{manualPanel}</div>}
        </div>
      )}
    </div>
  )
}
