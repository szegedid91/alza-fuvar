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
import Icon, { type IconName } from '../components/Icon'
import { useCrewConflicts } from '../lib/crewConflicts'
import { usePhotoHelpRequests, useWaiveInspection } from '../lib/photoHelp'
import { useRealtimeInvalidate } from '../hooks/useRealtime'
import ConfirmButton from '../components/ConfirmButton'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import HelpSessionsCard from '../components/HelpSessionsCard'
import WaiverRequest from '../components/WaiverRequest'
import { inspectionPending } from '../lib/inspectionRule'
import { useRouteQuestion } from '../hooks/useRouteQuestion'
import RouteQuestion from '../components/RouteQuestion'
import { useFuelGate } from '../hooks/useDayEnd'
import { DestNavPrompt } from '../components/NavPromptOverlay'

interface HubItem { to: string; icon: IconName; title: string; desc: string; group?: string; badge?: number }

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
  useRealtimeInvalidate(isManagerOrAdmin ? currentWorkspaceId : null, ['check_ins', 'car_inspections', 'car_issues', 'help_sessions', 'profiles'], [['photo-help'], ['crew-conflicts'], ['home-counts']])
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

  // Számok a csempéken: mire kell ránézni (jóváhagyásra váró, nyitott autó-hiba, segítségkérés)
  const { data: counts } = useQuery({
    queryKey: ['home-counts', currentWorkspaceId],
    enabled: isManagerOrAdmin && !!currentWorkspaceId,
    refetchInterval: 60000,
    queryFn: async () => {
      const [p, i, h, bn] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('car_issues').select('id', { count: 'exact', head: true }).eq('workspace_id', currentWorkspaceId!).neq('status', 'resolved'),
        supabase.from('help_sessions').select('id', { count: 'exact', head: true }).eq('workspace_id', currentWorkspaceId!).is('ended_at', null).gt('last_seen_at', new Date(Date.now() - 90_000).toISOString()),
        supabase.from('box_notes').select('id', { count: 'exact', head: true }).eq('workspace_id', currentWorkspaceId!).eq('status', 'pending'),
      ])
      return { pending: p.count ?? 0, issues: i.count ?? 0, help: h.count ?? 0, boxNotes: bn.count ?? 0 }
    },
  })
  const managerHub: HubItem[] = [
    { group: 'Napi munka', to: '/attekintes', icon: 'layout-dashboard', title: 'Áttekintés', desc: 'Ki hol tart ma' },
    { group: 'Napi munka', to: '/beosztas-szerkeszto', icon: 'calendar', title: 'Beosztás', desc: 'Heti táblázat, párosok' },
    { group: 'Napi munka', to: '/jaratok', icon: 'map', title: 'Járatok', desc: 'Boxok sorrendje, terv' },
    { group: 'Napi munka', to: '/terkep', icon: 'map-pin', title: 'Térkép', desc: 'Autók élőben' },
    { group: 'Napi munka', to: '/elo-nezet', icon: 'life-buoy', title: 'Élő nézet', desc: 'Segítség, ha elakad', badge: counts?.help },
    // Jóváhagyás: a szabad regisztráció ki van kapcsolva (csak meghívóval lehet belépni), ezért a csempe csak akkor jelenik meg,
    // ha mégis van jóváhagyásra váró fiók
    ...((counts?.pending ?? 0) > 0 ? [{ group: 'Emberek és autók', to: '/jovahagyas', icon: 'user-check', title: 'Jóváhagyás', desc: 'Új regisztrációk', badge: counts?.pending } as HubItem] : []),
    { group: 'Emberek és autók', to: '/tagok', icon: 'users', title: 'Tagok', desc: 'Szerepek, meghívók' },
    { group: 'Emberek és autók', to: '/emberek', icon: 'user', title: 'Adatlapok', desc: 'Egy ember minden adata, diagramokkal' },
    { group: 'Emberek és autók', to: '/autok', icon: 'truck', title: 'Autók', desc: 'QR-kódok, kategóriák' },
    { group: 'Emberek és autók', to: '/hibak', icon: 'wrench', title: 'Autó-hibák', desc: 'Bejelentések', badge: counts?.issues },
    { group: 'Pénz és kimutatás', to: '/riportok', icon: 'trending-up', title: 'Riportok', desc: 'Napok, órák, üzemanyag' },
    { group: 'Pénz és kimutatás', to: '/elolegek', icon: 'wallet', title: 'Előleg / levonás', desc: 'Rögzítés' },
    { group: 'Pénz és kimutatás', to: '/bizonyitek', icon: 'camera', title: 'Bizonyíték-fotók', desc: 'Kosz, törés' },
    { group: 'Előzmények', to: '/box-lapok', icon: 'package', title: 'Box-lapok', desc: 'Napi szállítási lapok' },
    { group: 'Előzmények', to: '/tortenet', icon: 'history', title: 'Előzmények', desc: 'Autók, cserék, események' },
    { group: 'Előzmények', to: '/kepek', icon: 'image', title: 'Képek', desc: 'Autó, nap, ember szerint' },
    { group: 'Előzmények', to: '/boxok', icon: 'map-pin', title: 'AlzaBoxok', desc: 'Hol van a box?', badge: counts?.boxNotes },
  ]
  if (isAdmin) {
    managerHub.push({ group: 'Pénz és kimutatás', to: '/ber', icon: 'calculator', title: 'Bér / kimutatás', desc: 'Bér, Excel export' })
    managerHub.push({ group: 'Pénz és kimutatás', to: '/statisztika', icon: 'target', title: 'Statisztika', desc: 'Átlagok, rangsorok' })
    managerHub.push({ group: 'Előzmények', to: '/naplo', icon: 'scroll', title: 'Napló', desc: 'Ki mit módosított' })
    managerHub.push({ group: 'Előzmények', to: '/jarat-valtozasok', icon: 'map', title: 'Járat-változások', desc: 'Feltöltésről feltöltésre, diagramokkal' })
  }
  const hubGroups = ['Napi munka', 'Emberek és autók', 'Pénz és kimutatás', 'Előzmények']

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

      {isManagerOrAdmin && hubGroups.map((g) => (
        <div key={g} className="hub-group">
          <div className="card-title">{g}</div>
          <div className="hub">
            {managerHub.filter((i) => i.group === g).map((i) => (
              <Link key={i.to} to={i.to}>
                <Icon name={i.icon} />
                <div style={{ minWidth: 0 }}>
                  <div className="name">{i.title}</div>
                  <div className="tiny muted">{i.desc}</div>
                </div>
                {!!i.badge && <span className="badge warning hub-badge">{i.badge}</span>}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
