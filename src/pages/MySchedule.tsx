import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { subscribeWithRetry } from '../lib/realtimeRetry'
import { resolveContacts, telHref } from '../lib/names'
import { useAuth } from '../context/AuthContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { todayISO, formatDate, formatHuf, swapStatusLabel, dailyRoleLabel, type DailyRole } from '../lib/labels'
import CarTimeline, { type TimelineEntry } from '../components/CarTimeline'
import { useRoutes } from '../hooks/useRoutes'
import Icon from '../components/Icon'
import Skeleton from '../components/Skeleton'
import { weekLabel, addDays } from '../lib/calendar'
import { isNightRound, NIGHT_START, MORNING_START } from '../lib/payroll'
import type { Tables } from '../lib/database.types'
import { errMsg } from '../lib/errors'

type SwapRequest = Tables<'swap_requests'>

const DAY_NAMES = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap']

// Cserét a mai naptól 7 napra előre lehet kérni (a DB-trigger is ezt kényszeríti)
const SWAP_DAYS_AHEAD = 7

// Helyi (Budapest) naptári nap ISO formában — nem UTC!
const localISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export default function MySchedule() {
  const { profile } = useAuth()
  const { currentWorkspaceId } = useWorkspace()
  const qc = useQueryClient()
  const today = todayISO()
  const { data: routes } = useRoutes()
  const routeCode = (id: string | null | undefined) => (routes ?? []).find((r) => r.id === id)?.code ?? null

  // Heti nézet: 0 = aktuális hét, -1 = előző, +1 = következő
  const [weekOffset, setWeekOffset] = useState(0)
  const weekDays = (() => {
    const d = new Date()
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + weekOffset * 7) // hétfő
    return Array.from({ length: 7 }, (_, i) => {
      const x = new Date(d)
      x.setDate(d.getDate() + i)
      return localISO(x)
    })
  })()

  const { data: weekShifts } = useQuery({
    queryKey: ['my-week', currentWorkspaceId, profile?.id, weekDays[0]],
    enabled: !!currentWorkspaceId && !!profile,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('shifts')
        .select('*, car:cars(plate,label,category:car_categories(name))')
        .eq('workspace_id', currentWorkspaceId!)
        .or(`driver_id.eq.${profile!.id},loader_id.eq.${profile!.id},trainee_id.eq.${profile!.id}`)
        .gte('work_date', weekDays[0])
        .lte('work_date', weekDays[6])
        .order('work_date')
      if (error) throw error
      const rows = data ?? []
      const contacts = await resolveContacts(rows.flatMap((s) => [s.driver_id, s.loader_id, s.trainee_id]))
      return rows.map((s) => ({ ...s, _contacts: contacts }))
    },
  })

  const { data: shifts, isLoading } = useQuery({
    queryKey: ['my-shifts', currentWorkspaceId, profile?.id],
    enabled: !!currentWorkspaceId && !!profile,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('shifts')
        .select('*, car:cars(plate,label)')
        .eq('workspace_id', currentWorkspaceId!)
        .or(`driver_id.eq.${profile!.id},loader_id.eq.${profile!.id},trainee_id.eq.${profile!.id}`)
        .gte('work_date', today)
        .order('work_date').order('round')
      if (error) throw error
      const rows = data ?? []
      const contacts = await resolveContacts(rows.flatMap((s) => [s.driver_id, s.loader_id, s.trainee_id]))
      return rows.map((s) => ({ ...s, _contacts: contacts }))
    },
  })

  // Cserekérések a saját beosztásokhoz
  const { data: swaps } = useQuery({
    queryKey: ['my-swaps', currentWorkspaceId, profile?.id],
    enabled: !!currentWorkspaceId && !!profile,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('swap_requests')
        .select('*')
        .eq('workspace_id', currentWorkspaceId!)
        .or(`requested_by.eq.${profile!.id},partner_id.eq.${profile!.id}`)
        .order('created_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return (data ?? []) as SwapRequest[]
    },
    // Tartalék: ha a realtime kapcsolat épp megszakadt (pl. iOS háttér után),
    // 20 mp-enként akkor is frissül — nem kell kézzel frissíteni az appot
    refetchInterval: 20_000,
  })

  // Élő frissítés: ha cserekérés érkezik hozzám (vagy az enyém változik),
  // azonnal megjelenik a döntő kártya / az új állapot.
  useEffect(() => {
    if (!profile?.id) return
    const invalidate = () => {
      void qc.invalidateQueries({ queryKey: ['my-swaps'] })
      // jóváhagyott csere a beosztást is átírja (sofőr ↔ rakodó)
      void qc.invalidateQueries({ queryKey: ['my-shifts'] })
      void qc.invalidateQueries({ queryKey: ['my-week'] })
    }
    const uid = profile.id
    // Megszakadás után új csatorna nyílik (egy példányra csak egyszer lehet feliratkozni); egyedi név,
    // hogy a még lezáródó előző példányt ne kapjuk vissza
    return subscribeWithRetry({
      create: () => supabase
        .channel(`my-swaps-${uid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'swap_requests', filter: `partner_id=eq.${uid}` }, invalidate)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'swap_requests', filter: `requested_by=eq.${uid}` }, invalidate),
      remove: (ch) => { void supabase.removeChannel(ch) },
      onSubscribed: invalidate,
    })
  }, [profile?.id, qc])

  // Cserekérés-ablak: ma … ma+7 nap (helyi naptár szerint)
  const swapWindowEnd = (() => {
    const d = new Date()
    d.setDate(d.getDate() + SWAP_DAYS_AHEAD)
    return localISO(d)
  })()
  const swapWindowOpen = (workDate: string) => workDate >= today && workDate <= swapWindowEnd

  const [actionError, setActionError] = useState<string | null>(null)

  // Mai autóhasználat idővonala (napközbeni autócserékkel)
  const { data: myTimeline } = useQuery<TimelineEntry[]>({
    queryKey: ['my-car-timeline', currentWorkspaceId, profile?.id, today],
    enabled: !!currentWorkspaceId && !!profile,
    queryFn: async () => {
      const { data, error } = await supabase.from('check_ins')
        .select('checked_in_at, checked_out_at, switch_reason, car:cars!check_ins_car_id_fkey(plate)')
        .eq('workspace_id', currentWorkspaceId!)
        .eq('user_id', profile!.id)
        .eq('work_date', today)
        .order('checked_in_at')
      if (error) throw error
      return (data ?? []).map((r) => ({
        plate: (r.car as unknown as { plate: string } | null)?.plate ?? '?',
        from: r.checked_in_at,
        to: r.checked_out_at,
        reason: r.switch_reason,
      }))
    },
  })

  // 30 perces cserekérés-korlát: a legutóbbi saját kérésünk óta hátralévő idő.
  // A szerver (DB-trigger) is kikényszeríti, itt csak a gombot tiltjuk le hozzá.
  const [nowTick, setNowTick] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const myLastRequestAt = (swaps ?? [])
    .filter((r) => r.requested_by === profile?.id)
    .reduce<string | null>((m, r) => (!m || r.created_at > m ? r.created_at : m), null)
  const cooldownLeftMin = myLastRequestAt
    ? Math.max(0, Math.ceil((new Date(myLastRequestAt).getTime() + 30 * 60 * 1000 - nowTick) / 60_000))
    : 0

  const requestSwap = useMutation({
    mutationFn: async ({ shiftId, partnerId, workspaceId }: { shiftId: string; partnerId: string | null; workspaceId: string }) => {
      const { error } = await supabase.from('swap_requests').insert({
        workspace_id: workspaceId, // a shift munkaterülete (több-workspace-es usernél eltérhet az aktívtól)
        shift_id: shiftId,
        requested_by: profile!.id,
        partner_id: partnerId, // a társnak is jóvá kell hagynia (a menedzser felülbírálhat)
        note: 'Sofőr ↔ rakodó csere',
      })
      if (error) throw error
    },
    onSuccess: () => { setActionError(null); setNowTick(Date.now()); void qc.invalidateQueries({ queryKey: ['my-swaps'] }) },
    onError: (e) => setActionError('A cserekérés nem sikerült: ' + errMsg(e, 'ismeretlen hiba')),
  })

  // A társ döntése egy hozzá beérkező cserekérésről
  const partnerDecide = useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) => {
      const { error } = await supabase.rpc('partner_decide_swap', { p_request_id: id, p_accept: accept })
      if (error) throw error
    },
    onSuccess: () => { setActionError(null); void qc.invalidateQueries({ queryKey: ['my-swaps'] }) },
    onError: (e) => setActionError('A döntés mentése nem sikerült: ' + errMsg(e, 'ismeretlen hiba')),
  })

  // Hozzám beérkező, döntésre váró cserekérések (én vagyok a társ)
  const incoming = (swaps ?? []).filter(
    (r) => r.partner_id === profile?.id && r.status === 'pending' && r.partner_decision === 'pending',
  )

  const { data: todayAdj } = useQuery({
    // Kulcsban az 'adv': a régi (levonást is tartalmazó) cache-elt sorok ne
    // jelenjenek meg "Előleg" felirattal az első frissülés előtt
    queryKey: ['my-adv-today', currentWorkspaceId, profile?.id, today],
    enabled: !!currentWorkspaceId && !!profile,
    queryFn: async () => {
      // A munkatárs csak az előlegeit látja — a levonás a vezetőség/bérlap dolga
      const { data, error } = await supabase.from('adjustments').select('*')
        .eq('workspace_id', currentWorkspaceId!)
        .eq('user_id', profile!.id)
        // a MA kifizetett előleg: a kifizetés napja szerint (régi tételnél ez a tétel dátuma)
        .or(`paid_on.eq.${today},and(paid_on.is.null,work_date.eq.${today})`)
        .eq('type', 'advance').order('created_at')
      if (error) throw error
      return data ?? []
    },
  })

  const advances = (todayAdj ?? []).reduce((s, a) => s + Number(a.amount), 0)

  // Név-térkép a bejövő kérések kiírásához (a shifts lekérdezés _contacts-jából)
  type Contact = { name: string | null; phone: string | null }
  const anyContacts = (shifts?.[0]?._contacts ?? {}) as Record<string, Contact>

  return (
    <div className="stack">
      <h2>Beosztásom</h2>

      {actionError && <div className="alert error">{actionError}</div>}

      {incoming.length > 0 && (
        <div className="card stack primary" style={{ borderColor: 'var(--warning)' }}>
          <div className="card-title"><Icon name="repeat" style={{ color: 'var(--warning)' }} />Cserekérés vár a döntésedre</div>
          {incoming.map((r) => {
            const sh = shifts?.find((s) => s.id === r.shift_id)
            return (
              <div key={r.id} className="stack" style={{ gap: 6 }}>
                <div className="small">
                  <strong>{anyContacts[r.requested_by]?.name ?? 'Egy munkatárs'}</strong> cserélne veled
                  {sh ? ` (${formatDate(sh.work_date)} — sofőr ↔ rakodó)` : ' (sofőr ↔ rakodó)'}.
                </div>
                <div className="stop-actions">
                  <button className="btn ghost" disabled={partnerDecide.isPending}
                    onClick={() => partnerDecide.mutate({ id: r.id, accept: false })}>Elutasítom</button>
                  <button className="btn" disabled={partnerDecide.isPending}
                    onClick={() => partnerDecide.mutate({ id: r.id, accept: true })}><Icon name="check" />Elfogadom</button>
                </div>
              </div>
            )
          })}
          <p className="tiny muted" style={{ margin: 0 }}>A végső szót a menedzser mondja ki.</p>
        </div>
      )}

      <div className={`card stack${incoming.length === 0 ? ' primary' : ''}`} style={{ gap: 8 }}>
        <div className="between">
          <div className="card-title" style={{ marginBottom: 0 }}><Icon name="calendar" />{weekLabel(weekDays[0], weekDays[6])}</div>
          <div className="row" style={{ gap: 2, alignItems: 'center' }}>
            <button className="icon-btn" onClick={() => setWeekOffset((o) => o - 1)} aria-label="Előző hét"><Icon name="chevron-left" /></button>
            {weekOffset !== 0 && (
              <button className="btn ghost sm" onClick={() => setWeekOffset(0)}>Ma</button>
            )}
            <button className="icon-btn" onClick={() => setWeekOffset((o) => o + 1)} aria-label="Következő hét"><Icon name="chevron-right" /></button>
          </div>
        </div>
        <div className="stack" style={{ gap: 0 }}>
          {weekDays.map((dISO, i) => {
            // időrendben: az előző este induló éjszakai kör, utána a reggeli
            const dayShifts = (weekShifts ?? []).filter((s) => s.work_date === dISO).sort((a, b) => (a.round ?? 1) - (b.round ?? 1))
            const sh = dayShifts[0]
            // Box-műszak: mikor indul — az éjszakai kör az ELŐZŐ este, a reggeli hajnalban
            const night = dayShifts.some((x) => isNightRound(x)), morning = dayShifts.some((x) => x.is_box && x.round === 2)
            const prevDay = DAY_NAMES[(i + 6) % 7].toLowerCase()
            const when = night && morning ? `${prevDay} este ${NIGHT_START} – ${DAY_NAMES[i].toLowerCase()} délelőtt`
              : night ? `${prevDay} este ${NIGHT_START}, csak éjszakai kör`
              : morning ? `reggel ${MORNING_START}, csak reggeli kör` : null
            const isToday = dISO === today
            const car = sh?.car as unknown as { plate: string; label: string | null; category: { name: string } | null } | null
            const contacts = (sh?._contacts ?? {}) as Record<string, Contact>
            const me = profile?.id
            const myRole: DailyRole = sh?.driver_id === me ? 'driver' : sh?.loader_id === me ? 'loader' : 'trainee'
            // Társ: a páros másik tagja; betanulónak a sofőr
            const partnerId = sh ? (myRole === 'driver' ? (sh.loader_id ?? sh.trainee_id) : sh.driver_id) : null
            return (
              <div
                key={dISO}
                className="between"
                style={{
                  padding: '6px 8px',
                  borderTop: i > 0 ? '1px solid var(--border)' : 'none',
                  borderRadius: isToday ? 8 : 0,
                  background: isToday ? 'color-mix(in srgb, var(--primary) 10%, transparent)' : 'transparent',
                  opacity: sh ? 1 : 0.55,
                }}
              >
                <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                  <span className="small" style={{ fontWeight: isToday ? 800 : 600, minWidth: 78 }}>
                    {DAY_NAMES[i]}{isToday ? ' · ma' : ''}
                  </span>
                  {sh ? (
                    <span className="small">
                      {car?.category?.name ? <span className="muted">{car.category.name} · </span> : ''}<span className="num">{car?.plate ?? '–'}</span>
                      {partnerId && contacts[partnerId]?.name ? (
                        <span className="muted"> · {contacts[partnerId]!.name}</span>
                      ) : null}
                      {when && <span className="tiny muted" style={{ display: 'block' }}><Icon name="moon" size={12} style={{ verticalAlign: -2 }} /> {when}</span>}
                    </span>
                  ) : (
                    <span className="small muted">Szabadnap</span>
                  )}
                </div>
                {sh && <span className="badge primary">{dailyRoleLabel[myRole]}{dayShifts.length > 1 ? ` · ${dayShifts.map((x) => routeCode(x.route_id) ?? '–').join(' + ')} járat` : routeCode(sh.route_id) ? ` · ${routeCode(sh.route_id)} járat` : ''}</span>}
              </div>
            )
          })}
        </div>
        <div className="tiny muted" style={{ textAlign: 'right' }}>
          Ezen a héten: {new Set((weekShifts ?? []).map((s) => s.work_date)).size} nap
        </div>
      </div>

      {/* Csak ha ma volt előleg — üresen csak zaj lenne */}
      {advances > 0 && (
      <div className="card">
        <div className="card-title"><Icon name="banknote" />Mai előleg</div>
        <div className="between"><span className="muted small">Ma felvett előleg</span><span className="badge money">{formatHuf(advances)}</span></div>
        {(todayAdj?.length ?? 0) > 0 && (
          <div className="list" style={{ marginTop: 10 }}>
            {todayAdj!.map((a) => (
              <div key={a.id} className="between">
                <span className="small">Előleg{a.reason ? ` · ${a.reason}` : ''}</span>
                <span className="small">{formatHuf(Number(a.amount))}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {isLoading && <Skeleton rows={3} />}
      {!isLoading && (shifts?.length ?? 0) === 0 && (
        <div className="empty">
          <span className="ico"><Icon name="calendar" size={40} /></span>
          Nincs közelgő beosztásod.
          <div className="tiny muted" style={{ marginTop: 6 }}>Ha a menedzser beoszt, értesítést kapsz, és itt megjelenik.</div>
        </div>
      )}

      {((myTimeline?.length ?? 0) > 1 || myTimeline?.some((e) => e.reason)) && (
        <div className="card stack">
          <div className="card-title"><Icon name="history" />Mai autóhasználat</div>
          <CarTimeline entries={myTimeline!} />
        </div>
      )}

      {shifts?.map((s) => {
        const car = s.car as unknown as { plate: string; label: string | null } | null
        const contacts = (s._contacts ?? {}) as Record<string, Contact>
        const iAmDriver = s.driver_id === profile?.id
        const iAmLoader = s.loader_id === profile?.id
        const roleKey: DailyRole = iAmDriver ? 'driver' : iAmLoader ? 'loader' : 'trainee'
        // Cserepartner csak sofőr↔rakodó között; a betanuló a sofőrrel ül
        const partnerId = iAmDriver ? s.loader_id : iAmLoader ? s.driver_id : null
        const shownPartnerId = partnerId ?? (roleKey === 'trainee' ? (s.driver_id ?? s.loader_id) : null)
        const partner = shownPartnerId ? contacts[shownPartnerId]?.name ?? null : null
        const partnerTel = shownPartnerId ? telHref(contacts[shownPartnerId]?.phone) : null
        const traineeName = s.trainee_id && s.trainee_id !== profile?.id ? contacts[s.trainee_id]?.name ?? 'betanuló' : null
        const myRole = dailyRoleLabel[roleKey]
        // Box-kör: az éjszakai az indulás ESTÉJÉN szerepel (a munkanap előtti nap), a reggeli a saját napján
        const nightRow = isNightRound(s)
        const slotDay = nightRow ? addDays(s.work_date, -1) : s.work_date
        const alsoMorning = nightRow && (shifts ?? []).some((x) => x.work_date === s.work_date && x.is_box && x.round === 2)
        // Legutóbbi cserekérés ehhez a shifthez
        const swap = (swaps ?? []).find((r) => r.shift_id === s.id)
        return (
          <div key={s.id} className="card stack">
            <div className="between">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>
                  {formatDate(slotDay)}
                  <span className="muted" style={{ fontWeight: 500, fontSize: 13 }}> · {new Date(`${slotDay}T12:00:00`).toLocaleDateString('hu-HU', { weekday: 'long' })}{s.is_box ? (nightRow ? ` este ${NIGHT_START}` : ` reggel ${MORNING_START}`) : ''}</span>
                </div>
                <div className="muted small"><span className="num">{car?.plate ?? '–'}</span>{car?.label ? ` · ${car.label}` : ''}</div>
              </div>
              <span className="badge primary"><Icon name={iAmDriver ? 'truck' : iAmLoader ? 'package' : 'user'} />{myRole}{routeCode(s.route_id) ? ` · ${routeCode(s.route_id)} járat` : ''}{s.is_box ? (nightRow ? ' · éjszakai' : ' · reggeli') : ''}</span>
            </div>
            {alsoMorning && <div className="tiny muted"><Icon name="sun" size={12} style={{ verticalAlign: -2 }} /> Utána a reggeli kört is te viszed ({MORNING_START}).</div>}
            {traineeName && <div className="between"><span className="muted small">Betanuló veletek</span><span className="small">{traineeName}</span></div>}
            {/* Társ csak akkor, ha tényleg van (egyfős box-autónál nincs sor) */}
            {shownPartnerId && <div className="between">
              <span className="muted small">Társ</span>
              {partnerTel ? (
                // Egy koppintás = hívás (a telefon tárcsázója nyílik meg)
                <a className="btn secondary sm auto" href={partnerTel} style={{ textDecoration: 'none' }}>
                  <Icon name="phone" />{partner || 'Társ'}
                </a>
              ) : (
                <span className="small">
                  {partner || 'Nincs megadva'}
                  {partner && <span className="tiny muted"> · nincs telefonszám</span>}
                </span>
              )}
            </div>}
            {partnerId && !swapWindowOpen(s.work_date) && (
              <span className="tiny muted">Cserét legfeljebb egy héttel előre lehet kérni.</span>
            )}
            {partnerId && swapWindowOpen(s.work_date) && (
              swap && swap.status === 'pending' ? (
                <div className="stack" style={{ gap: 4 }}>
                  <span className="badge warning" style={{ width: 'fit-content' }}><Icon name="repeat" />Csere: {swapStatusLabel[swap.status]}</span>
                  <span className="tiny muted">
                    {/* A társ nézetéből ő maga a döntő — ne "a társ" néven írjuk ki */}
                    {swap.partner_id === profile?.id
                      ? (swap.partner_decision === 'approved' ? 'Elfogadtad'
                        : swap.partner_decision === 'rejected' ? 'Elutasítottad'
                        : 'Még nem döntöttél')
                      : `Társ (${partner ?? '?'}): ${swap.partner_decision === 'approved' ? 'elfogadta'
                        : swap.partner_decision === 'rejected' ? 'elutasította'
                        : 'még nem döntött'}`}
                    {' '}· a menedzser hagyja jóvá
                  </span>
                </div>
              ) : (
                <>
                  {swap && <span className="tiny muted">Legutóbbi csere: {swapStatusLabel[swap.status]}</span>}
                  <button
                    className="btn ghost sm"
                    disabled={requestSwap.isPending || cooldownLeftMin > 0}
                    onClick={() => requestSwap.mutate({ shiftId: s.id, partnerId, workspaceId: s.workspace_id })}
                  >
                    <Icon name={cooldownLeftMin > 0 ? 'clock' : 'repeat'} />
                    {cooldownLeftMin > 0
                      ? `Új csere kérése ${cooldownLeftMin} perc múlva lehetséges`
                      : 'Csere kérése (sofőr ↔ rakodó)'}
                  </button>
                </>
              )
            )}
          </div>
        )
      })}
      <p className="tiny muted" style={{ textAlign: 'center' }}>
        Cserét a mai naptól egy héttel előre lehet kérni. A cserét a menedzser hagyja jóvá — akár aznap is.
        Jóváhagyás után a szereped automatikusan frissül.
      </p>
    </div>
  )
}
