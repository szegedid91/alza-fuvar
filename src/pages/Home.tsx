import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { useToday, todayIsBox } from '../hooks/useToday'
import { isCrewRole } from '../lib/labels'
import TodayStepper from '../components/TodayStepper'
import ParkCarButton from '../components/ParkCarButton'
import StatusCard from '../components/StatusCard'
import SetOffCard from '../components/SetOffCard'
import { useTodayStatusEvents } from '../lib/statusEvents'
import { useMyRoutesToday } from '../hooks/useMyRoutesToday'
import { dayComplete, allRoundsDone } from '../lib/rounds'
import { CleaningCard } from './Inspection'
import RouteCard from '../components/RouteCard'
import RouteTakeover from '../components/RouteTakeover'
import Icon from '../components/Icon'
import { useCrewConflicts } from '../lib/crewConflicts'
import { usePhotoHelpRequests, useWaiveInspection } from '../lib/photoHelp'
import { useRealtimeInvalidate } from '../hooks/useRealtime'
import ConfirmButton from '../components/ConfirmButton'
import { useHomeCounts } from '../hooks/useHomeCounts'
import { HUB_GROUPS, groupBadge, managerHubItems, type HubItem } from '../lib/managerHub'
import ManagerToday from '../components/ManagerToday'
import HubTiles from '../components/HubTiles'
import HelpSessionsCard from '../components/HelpSessionsCard'
import WaiverRequest from '../components/WaiverRequest'
import { inspectionPending } from '../lib/inspectionRule'
import { useRouteQuestion } from '../hooks/useRouteQuestion'
import RouteQuestion from '../components/RouteQuestion'
import { useFuelGate } from '../hooks/useDayEnd'
import { DestNavPrompt } from '../components/NavPromptOverlay'

const HUB_OPEN_KEY = 'alza-hub-open'

export default function Home() {
  const { profile } = useAuth()
  const { currentWorkspaceId } = useWorkspace()
  const role = profile?.role
  const isCrew = isCrewRole(role)
  const isManagerOrAdmin = role === 'manager' || role === 'admin'
  const isAdmin = role === 'admin'
  const { data: today } = useToday()
  // Úton vagyok: a „Kiindultam” jelzés után (amíg nincs „Járat kész” / „Elszámoltam”)
  // a kezdőlap csak a járatot, a jelzéseket és a gyorslinkeket mutatja — a napi lépéssor és a fejléc részletei eltűnnek
  const { data: todayStatus } = useTodayStatusEvents()
  // „Elindultam” — a nap első jelzése, becsekkolás előtt; amíg nincs meg, a kezdőlapon csak ez a gomb van
  const setOffAt = todayStatus?.find((s) => s.kind === 'set_off')?.at ?? null
  // Járat-fázis a jelzésekből (ciklus, 2. körre is): Megérkeztem → látszik, inaktív;
  // Kiindultam → aktív és felülre kerül; Járat kész → eltűnik, újra a Megérkeztem következik
  const lastPhase = [...(todayStatus ?? [])].reverse().find((s) => s.kind === 'arrived' || s.kind === 'departed' || s.kind === 'done')?.kind ?? null
  const arrived = lastPhase === 'arrived' || lastPhase === 'departed'
  const departed = lastPhase === 'departed'
  const anyDone = (todayStatus ?? []).some((s) => s.kind === 'done')
  // A nap vége: minden mai kör kész, és az utolsó után megvolt az elszámolás (két körnél az első elszámolás még nem zárja a napot)
  const { data: myRoutes } = useMyRoutesToday()
  // amíg a mai járatok nem töltődtek be, nem döntünk (0 körrel az első elszámolás lezártnak mutatná a napot)
  const settled = !!todayStatus && !!myRoutes && dayComplete(myRoutes.length, todayStatus)
  // Az utolsó kör is kész: nincs több járat-kártya és kiindulás, a raktári rész (elszámolás, nap vége) jön
  const roundsOver = !!todayStatus && !!myRoutes && allRoundsDone(myRoutes.length, todayStatus)
  // Zár: van mai becsekkolás, de nincs kész ellenőrzés és nincs vezetői engedély
  const inspectionLocked = isCrew && inspectionPending(today)

  // „Melyik járatot viszed?” — megérkezés után, kiindulás előtt, Box-napon: ha a mostani körre nincs járat a beosztásban,
  // a futár választ (a vezetők értesítést kapnak). Amíg a kérdés él, a jelzés-kártya (Kiindultam) nem látszik.
  const [routeSkipped, setRouteSkipped] = useState(false)
  const canAskRoute = isCrew && !inspectionLocked && !!today?.checkin && !today.checkin.checked_out_at && arrived && !departed && todayIsBox(today) && !routeSkipped
  const { data: routeQ } = useRouteQuestion(canAskRoute)
  const askRoute = canAskRoute && routeQ?.ask === true

  // Vezetőnek: túl sokan egy autón — ezt rendezni kell, a kezdőlapon is kiemeljük
  const { data: conflicts } = useCrewConflicts(isManagerOrAdmin)
  // Vezetőnek: valaki fotó nélkül kér továbbengedést — a kezdőlapon is kiemeljük, ne csak az Áttekintésben
  const { data: photoHelp } = usePhotoHelpRequests(isManagerOrAdmin)
  const waive = useWaiveInspection()
  // Realtime: engedélykérés, fotózás, autó-hiba, segítségkérés, jóváhagyás — a vezető kezdőlapja azonnal frissüljön, ne 30–60 mp késéssel
  useRealtimeInvalidate(isManagerOrAdmin ? currentWorkspaceId : null, ['check_ins', 'car_inspections', 'car_issues', 'help_sessions', 'profiles', 'shifts', 'status_events', 'swap_requests'], [['photo-help'], ['crew-conflicts'], ['home-counts'], ['manager-today']])
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })

  // Crew: a "Mai nap" lépéssor a főszereplő, ezek csak gyorslinkek — ami az
  // alsó menüben is ott van (beolvasás, autó-hiba, beosztás), azt nem ismételjük
  // Tankolás csak nem elektromos autónál (az autónál állítható a hajtás)
  const electric = today?.car?.fuel_type === 'electric'
  // nap vége: dízel / benzines autónál tankolás (blokkal) az autó lerakása előtt
  const fuelGate = useFuelGate(today?.car ?? null, today?.date ?? '')
  // Autó-ellenőrzés gyorslink nincs: a fotósor a becsekkolás / autócsere után automatikusan jön
  const crewLinks: HubItem[] = [
    ...(electric ? [] : [{ to: '/tankolas', icon: 'fuel', title: 'Tankolás', desc: '' } as HubItem]),
    { to: '/takaritas', icon: 'sparkles', title: 'Takarítás', desc: '' },
    { to: '/esemeny', icon: 'alert-triangle', title: 'Esemény / baleset', desc: '' },
    { to: '/boxok', icon: 'package', title: 'AlzaBox kereső', desc: '' },
  ]

  // Számok a csempéken és a „Ma” kártyán: mire kell ránézni
  const { data: counts } = useHomeCounts(isManagerOrAdmin)
  const managerHub = managerHubItems(isAdmin, counts)
  // A csempe-csoportok összecsukhatók (a választás megmarad): alapból csak a napi munka van nyitva,
  // minden más egy koppintás — vagy az alsó menü „Több” pontja
  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(HUB_OPEN_KEY) ?? 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : ['Napi munka'] } catch { return ['Napi munka'] }
  })
  const toggleGroup = (g: string) => setOpenGroups((cur) => {
    const next = cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]
    try { localStorage.setItem(HUB_OPEN_KEY, JSON.stringify(next)) } catch { /* privát mód: csak erre a megnyitásra szól */ }
    return next
  })

  return (
    <div className="stack">

      {/* Becsekkolás előtt: először az „Elindultam” (csak ez látszik, a mai autóval) — utána a Mai nap lépéssor a QR-gombbal */}
      {isCrew && today && !today.checkin && todayStatus && <SetOffCard setOffAt={setOffAt} />}
      {isCrew && !today?.checkin && !!setOffAt && <TodayStepper />}
      {/* Becsekkolás után, amíg az ellenőrzés (5 fotó vagy vezetői engedély) nincs meg: csak ez a kártya —
          a többi funkció zárva, elérhető: Beosztás, Autó-hiba */}
      {isCrew && inspectionLocked && today?.checkin && (
        <div className="card stack" style={{ borderColor: 'var(--warning)', gap: 8 }}>
          <div className="card-title" style={{ margin: 0 }}><Icon name="camera" />Autó-ellenőrzés — {today.car?.plate}</div>
          <Link to="/ellenorzes" className="btn" style={{ textDecoration: 'none' }}><Icon name="camera" />Fotók készítése (5 kép)</Link>
          <WaiverRequest checkinId={today.checkin.id} requestedAt={today.checkin.inspection_help_requested_at} />
          <div className="tiny muted">Amíg ez nincs meg, csak a Beosztás és az Autó-hiba érhető el.</div>
        </div>
      )}
      {/* „Járat kész” után: teljes képernyős „Navigáció indítása” a raktárba (a jelzés koppintása a WhatsAppot nyitotta) */}
      {isCrew && !!today?.checkin && !today.checkin.checked_out_at && <DestNavPrompt />}
      {/* Kiindulás után a járat felül; előtte (megérkezés után) a jelzések vannak felül */}
      {isCrew && !inspectionLocked && !!today?.checkin && !roundsOver && arrived && departed && <RouteCard active />}
      {askRoute && routeQ && <RouteQuestion question={routeQ} onSkip={() => setRouteSkipped(true)} />}
      {isCrew && !inspectionLocked && !!today?.checkin && !today.checkin.checked_out_at && !(settled && !today.checkin.checked_out_at) && !askRoute && <StatusCard roundsOver={roundsOver} onRoute={departed && (myRoutes?.length ?? 0) > 0} />}
      {isCrew && !inspectionLocked && !!today?.checkin && !roundsOver && arrived && !departed && <RouteCard active={false} />}
      {/* Járat átvétele menet közben: ha ezen az autón más járata fut, vagy egy kolléga járatát kell tovább vinni */}
      {isCrew && !inspectionLocked && !!today?.checkin && !today.checkin.checked_out_at && <RouteTakeover />}
      {/* „Mai nap” kártya becsekkolás után csak akkor, ha van mit mutatnia: volt már „Járat kész” (Box-lapok
          megtekintése) vagy a nap lezárult. Előtte felesleges — a futár a jelzés-gombot és a járatot látja. */}
      {isCrew && !inspectionLocked && !!today?.checkin && ((!arrived && anyDone) || roundsOver || !!today.checkin.checked_out_at) && !(settled && !today.checkin.checked_out_at) && <TodayStepper />}
      {/* Elszámolva, nincs több kör: már csak a takarítás (fotóval) és az autó lerakása / töltőre tétele van hátra */}
      {isCrew && !inspectionLocked && !!today?.checkin && !today.checkin.checked_out_at && settled && (
        <div className="card stack" style={{ borderColor: 'var(--success)', gap: 10 }}>
          <div className="card-title" style={{ margin: 0 }}><Icon name="flag" />Nap vége</div>
          <div className="small">Elszámoltál, a mai körök megvannak. {fuelGate.needed ? 'Három' : 'Két'} dolog maradt:</div>
          <div className="small" style={{ fontWeight: 700 }}>1. Takarítottad az autót?</div>
          {today.car && <CleaningCard car={today.car} date={today.date} askPhotos />}
          <div className="tiny muted">Ha nem takarítottál, ezt hagyd ki.</div>
          {/* Dízel / benzines autó: az autó lerakása előtt tankolás, a blokk fotójával */}
          {fuelGate.needed && (
            <>
              <div className="small" style={{ fontWeight: 700 }}>2. Autó megtankolva</div>
              {fuelGate.done ? (
                <div className="between" style={{ gap: 8 }}>
                  <span className="row" style={{ gap: 8, minWidth: 0 }}>
                    <span className="badge success"><Icon name="check" />Kész</span>
                    <span className="small">Megtankolva, a blokk feltöltve</span>
                  </span>
                  <Link to="/tankolas?napvege=1" className="link-btn tiny" style={{ textDecoration: 'none', flexShrink: 0 }}>még egy</Link>
                </div>
              ) : (
                <>
                  <Link to="/tankolas?napvege=1" className="btn secondary" style={{ textDecoration: 'none' }}><Icon name="fuel" />Tankolás — blokk fotózása</Link>
                  {fuelGate.skipped
                    ? <div className="tiny muted">Jelezted, hogy ma nem tankoltál. <button type="button" className="link-btn inline tiny" onClick={() => fuelGate.setSkipped(false)}>visszavonás</button></div>
                    : (
                      <div className="row" style={{ gap: 6, justifyContent: 'center', alignItems: 'center' }}>
                        <span className="tiny muted">Tankold meg az autót, és fotózd le a blokkot.</span>
                        <ConfirmButton className="link-btn tiny" confirmLabel="Biztos? Nem tankoltam" onConfirm={() => fuelGate.setSkipped(true)}>Ma nem tankoltam</ConfirmButton>
                      </div>
                    )}
                </>
              )}
            </>
          )}
          <div className="small" style={{ fontWeight: 700 }}>{fuelGate.needed ? '3' : '2'}. {today.car?.fuel_type === 'electric' ? 'Autó lerakva, töltőre téve' : 'Autó lerakva'}</div>
          <ParkCarButton />
        </div>
      )}

      {isCrew && !inspectionLocked && !!today?.checkin && (
        <div>
          <div className="card-title" style={{ marginBottom: 8 }}>Gyorslinkek</div>
          <div className="chips">
            {crewLinks.map((i) => (
              <Link key={i.to} to={i.to} className="chip"><Icon name={i.icon} />{i.title}</Link>
            ))}
          </div>
        </div>
      )}

      {isManagerOrAdmin && <HelpSessionsCard />}
      {isManagerOrAdmin && (photoHelp?.length ?? 0) > 0 && (
        <div className="card stack" style={{ borderColor: 'var(--danger)', borderWidth: 2, gap: 8 }}>
          <div className="card-title" style={{ margin: 0, color: 'var(--danger)' }}>
            <Icon name="bell" />Engedélyt kér fotó nélkül ({photoHelp!.length})
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>Amíg nincs körbefotózva az autó, a munkatárs napja áll. Ha indokolt, itt engedheted tovább — a neved a becsekkolásra és a naplóba kerül.</p>
          {photoHelp!.map((p) => (
            <div key={p.checkinId} className="between" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              <span className="small" style={{ minWidth: 0 }}>
                <strong>{p.name}</strong> · <span className="num">{p.plate}</span> <span className="tiny muted">kérte {hhmm(p.helpAt)}</span>
              </span>
              <ConfirmButton className="btn sm auto" confirmLabel="Biztos? Továbbengedem" disabled={waive.isPending} onConfirm={() => waive.mutate(p.checkinId)}>
                <Icon name="shield-check" size={14} />Továbbengedés
              </ConfirmButton>
            </div>
          ))}
          <Link to="/attekintes" className="tiny muted row" style={{ gap: 4, textDecoration: 'none' }}>Részletek az Áttekintésben <Icon name="chevron-right" size={14} /></Link>
        </div>
      )}

      {isManagerOrAdmin && (conflicts?.length ?? 0) > 0 && (
        <Link to="/attekintes" className="card stack" style={{ borderColor: 'var(--danger)', borderWidth: 2, textDecoration: 'none', color: 'inherit', gap: 6 }}>
          <div className="card-title" style={{ margin: 0, color: 'var(--danger)' }}>
            <Icon name="users" />Megoldandó: túl sokan egy autón
          </div>
          {conflicts!.map((c) => (
            <div key={c.carId} className="small">
              <span className="num">{c.plate}</span> · {c.people.map((p) => p.name).join(', ')} <span className="tiny muted">({c.people.length} fő, {c.capacity} fős autó)</span>
            </div>
          ))}
          <div className="tiny muted row" style={{ gap: 4 }}>Rendezés az Áttekintésben <Icon name="chevron-right" size={14} /></div>
        </Link>
      )}

      {isManagerOrAdmin && <ManagerToday counts={counts} />}

      {isManagerOrAdmin && HUB_GROUPS.map((g) => {
        const open = openGroups.includes(g)
        const badge = groupBadge(managerHub, g)
        return (
          <div key={g} className="hub-group">
            <button type="button" className="hub-toggle" aria-expanded={open} onClick={() => toggleGroup(g)}>
              <span>{g}</span>
              <span className="row" style={{ gap: 8 }}>
                {!open && badge > 0 && <span className="badge warning">{badge}</span>}
                <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
              </span>
            </button>
            {open && <HubTiles items={managerHub.filter((i) => i.group === g)} />}
          </div>
        )
      })}
    </div>
  )
}
