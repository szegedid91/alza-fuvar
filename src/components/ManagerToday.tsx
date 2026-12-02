import { useMemo } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useCars } from '../hooks/useCars'
import { useCarCategories } from '../hooks/useCarCategories'
import { useRoutes } from '../hooks/useRoutes'
import { resolveNames } from '../lib/names'
import { operationalDayISO } from '../lib/workDay'
import { addDays, crewSizeFor, shortName } from '../lib/calendar'
import { dayNameOf, scheduleWarnings, sortRoutes, warningLine, type PlanShift } from '../lib/dayPlan'
import { crewState, planStatus } from '../lib/managerToday'
import type { HomeCounts } from '../lib/managerHub'
import Icon, { type IconName } from './Icon'

// ---- A vezető kezdőlapjának teteje: MA ----
// 1) kik dolgoznak a mostani munkanapon és hol tartanak, 2) mi vár a vezetőre, 3) kész-e a következő nap beosztása.
const dm = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.`

export default function ManagerToday({ counts }: { counts?: HomeCounts }) {
  const { currentWorkspaceId } = useWorkspace()
  const { data: cars } = useCars()
  const { data: categories } = useCarCategories()
  const { data: routes } = useRoutes()
  // ÉLŐ: a munkanap (este 18:00-tól a következő nap — az esti indulású éjszakai kör már oda tartozik)
  const day = operationalDayISO()
  const next = addDays(day, 1)

  const { data } = useQuery({
    queryKey: ['manager-today', currentWorkspaceId, day],
    enabled: !!currentWorkspaceId,
    refetchInterval: 60000,
    queryFn: async () => {
      const ws = currentWorkspaceId!
      const [sh, ci, ev] = await Promise.all([
        supabase.from('shifts').select('id, car_id, work_date, round, driver_id, loader_id, trainee_id, route_id, is_box').eq('workspace_id', ws).in('work_date', [day, next]),
        supabase.from('check_ins').select('user_id, car_id, checked_in_at, checked_out_at').eq('workspace_id', ws).eq('work_date', day),
        supabase.from('status_events').select('user_id, kind, at').eq('workspace_id', ws).eq('work_date', day).order('at'),
      ])
      for (const r of [sh, ci, ev]) if (r.error) throw r.error
      const shifts = (sh.data ?? []) as PlanShift[]
      const names = await resolveNames(shifts.flatMap((s) => [s.driver_id, s.loader_id, s.trainee_id]))
      return { shifts, checkins: ci.data ?? [], events: ev.data ?? [], names }
    },
  })

  const plateOf = (id: string) => (cars ?? []).find((c) => c.id === id)?.plate ?? '?'
  const nameOf = (id: string) => data?.names[id] ?? 'Ismeretlen'
  const crewOf = (id: string) => crewSizeFor(cars, categories, id)
  const code = (id: string | null) => (routes ?? []).find((r) => r.id === id)?.code ?? null

  // A mai munkanap autói: Box elöl (a járat sorrendjében), utána az XL
  const crews = useMemo(() => {
    const rows = (data?.shifts ?? []).filter((s) => s.work_date === day)
    const order = new Map(sortRoutes(routes ?? []).map((r, i) => [r.id, i]))
    const byCar = new Map<string, PlanShift[]>()
    for (const s of rows) { if (!byCar.has(s.car_id)) byCar.set(s.car_id, []); byCar.get(s.car_id)!.push(s) }
    return [...byCar].map(([carId, ss]) => {
      ss.sort((a, b) => (a.round ?? 1) - (b.round ?? 1))
      const isBox = ss.some((s) => s.is_box)
      const ids = [...new Set(ss.flatMap((s) => [s.driver_id, s.loader_id]).filter((x): x is string => !!x))]
      const lead = ss.find((s) => s.driver_id)?.driver_id ?? ids[0] ?? null
      const cis = (data?.checkins ?? []).filter((c) => ids.includes(c.user_id))
      const state = crewState({
        kinds: (data?.events ?? []).filter((e) => e.user_id === lead).map((e) => e.kind),
        checkedIn: cis.length > 0, checkedOut: cis.length > 0 && cis.every((c) => !!c.checked_out_at), isBox,
      })
      const routesText = isBox ? ss.map((s) => code(s.route_id) ?? '–').join(' + ') : ''
      return { carId, isBox, people: ids.map((id) => shortName(nameOf(id))).join(' + ') || '—', routesText, state, rank: (isBox ? 0 : 1000) + (order.get(ss[0]?.route_id ?? '') ?? 500) }
    }).sort((a, b) => a.rank - b.rank || plateOf(a.carId).localeCompare(plateOf(b.carId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, day, routes, cars])

  // A következő nap beosztása: hány autó, és mire kell ránézni
  const nextPlan = useMemo(() => {
    const rows = (data?.shifts ?? []).filter((s) => s.work_date === next)
    const w = scheduleWarnings(rows, { routes: routes ?? [], nameOf, plateOf, crewOf })
    return { status: planStatus(new Set(rows.map((s) => s.car_id)).size, w.length), warnings: w }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, next, routes, cars, categories])

  const todo: { to: string; icon: IconName; label: string; n: number }[] = [
    { to: '/elo-nezet', icon: 'life-buoy', label: 'segítséget kér', n: counts?.help ?? 0 },
    { to: '/hibak', icon: 'wrench', label: 'nyitott autó-hiba', n: counts?.issues ?? 0 },
    { to: '/beosztas-szerkeszto', icon: 'repeat', label: 'cserekérés', n: counts?.swaps ?? 0 },
    { to: '/jovahagyas', icon: 'user-check', label: 'jóváhagyásra vár', n: counts?.pending ?? 0 },
    { to: '/boxok', icon: 'package', label: 'Box-megjegyzés', n: counts?.boxNotes ?? 0 },
  ].filter((t) => t.n > 0)

  const toneColor = { muted: 'var(--text-dim)', info: 'var(--primary)', success: 'var(--success)', warning: 'var(--warning)' } as const

  return (
    <div className="card stack mt-card" style={{ gap: 12 }}>
      <div className="between">
        <div className="card-title" style={{ margin: 0 }}><Icon name="sun" />Ma — {dayNameOf(day)}, {dm(day)}</div>
        <Link to="/attekintes" className="tiny muted row" style={{ gap: 2, textDecoration: 'none' }}>Részletek <Icon name="chevron-right" size={14} /></Link>
      </div>

      {/* 1) Kik dolgoznak és hol tartanak */}
      {!data && <div className="tiny muted">Betöltés…</div>}
      {data && crews.length === 0 && <div className="tiny muted">Erre a munkanapra nincs beosztás.</div>}
      {crews.length > 0 && (
        <div className="mt-list">
          {crews.map((c) => (
            <div key={c.carId} className="mt-row">
              <span className="num mt-plate">{plateOf(c.carId)}</span>
              <span className="mt-who">{c.people}{c.routesText && <span className="muted"> · {c.routesText}</span>}</span>
              <span className="mt-state" style={{ color: toneColor[c.state.tone] }}>{c.state.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* 2) Mi vár rám */}
      <div className="mt-sec">
        <div className="mt-label">Rád vár</div>
        {todo.length === 0 ? <div className="tiny muted">Most nincs teendő.</div> : (
          <div className="chips">
            {todo.map((t) => (
              <Link key={t.to} to={t.to} className="chip" style={{ borderColor: 'var(--warning)' }}><Icon name={t.icon} /><strong>{t.n}</strong>&nbsp;{t.label}</Link>
            ))}
          </div>
        )}
      </div>

      {/* 3) Kész-e a következő nap beosztása */}
      <div className="mt-sec">
        <div className="between" style={{ gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div className="mt-label">Holnapi beosztás · {dayNameOf(next)}, {dm(next)}</div>
            <div className="small" style={{ fontWeight: 700, color: toneColor[nextPlan.status.tone] }}>
              <Icon name={nextPlan.status.tone === 'success' ? 'check-circle' : 'alert-triangle'} size={15} style={{ verticalAlign: -3 }} /> {nextPlan.status.text}
            </div>
          </div>
          <Link to={`/beosztas-szerkeszto?nap=${next}`} className="btn sm auto" style={{ textDecoration: 'none', flexShrink: 0 }}><Icon name="calendar" size={14} />Megnyitás</Link>
        </div>
        {nextPlan.warnings.slice(0, 4).map((w, i) => <div key={i} className="tiny muted">{warningLine(w)}</div>)}
        {nextPlan.warnings.length > 4 && <div className="tiny muted">és még {nextPlan.warnings.length - 4}…</div>}
      </div>
    </div>
  )
}
