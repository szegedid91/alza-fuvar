import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { useWorkspace } from '../context/WorkspaceContext'
import { monthRange } from '../lib/payroll'
import { addDays } from '../lib/calendar'
import { resolveNames } from '../lib/names'
import { todayISO } from '../lib/labels'
import { exportRowsToXlsx } from '../lib/export'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import {
  AREA_LABEL, ROLE_LABEL, filterWorkLog, sortWorkLog, workLogDayLabel, workLogExportRows, workLogRows, workLogSummary,
  type AreaFilter, type WorkLogRow, type WorkLogShift,
} from '../lib/workLog'
import Icon from './Icon'
import PersonPicker from './PersonPicker'

const AREAS: [AreaFilter, string][] = [['', 'Mind'], ['xl', 'XL'], ['box', 'Box'], ['night', 'Box éjszakai'], ['morning', 'Box reggeli']]
const PAGE = 60 // ennyi sor látszik egyszerre (a többi gombra jön)

// A hónap alapértelmezett időszaka: a hónap eleje → a hónap vége, de legfeljebb a mai nap
function defaultRange(ym: string, today: string): { from: string; to: string } {
  const r = monthRange(ym)
  const last = addDays(r.endExclusive, -1)
  return { from: r.start, to: r.start > today ? last : last < today ? last : today }
}

// „Ki mikor hol dolgozott”: szűrhető lista a beosztásból — időszak, ember, terület (XL / Box éjszakai / Box reggeli),
// járat és autó szerint; Excelbe letölthető. A nap a kör naptári napja (az éjszakai kör az indulás estéjén áll).
export default function WorkLogCard({ ym }: { ym: string }) {
  const { currentWorkspaceId, currentWorkspace } = useWorkspace()
  const today = todayISO()
  const [from, setFrom] = useState(() => defaultRange(ym, today).from)
  const [to, setTo] = useState(() => defaultRange(ym, today).to)
  const [userId, setUserId] = useState('')
  const [area, setArea] = useState<AreaFilter>('')
  const [routeId, setRouteId] = useState('')
  const [carId, setCarId] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)

  // a lap hónap-léptetője ezt a kártyát is viszi (az időszak utána kézzel szűkíthető)
  useEffect(() => { const r = defaultRange(ym, today); setFrom(r.from); setTo(r.to) }, [ym, today])
  useEffect(() => { setShown(PAGE) }, [from, to, userId, area, routeId, carId])

  const valid = !!from && !!to && from <= to
  const { data, isError, error, isLoading } = useQuery({
    queryKey: ['work-log', 'v2', currentWorkspaceId, from, to],
    enabled: !!currentWorkspaceId && valid,
    queryFn: async () => {
      const ws = currentWorkspaceId!
      // az időszak utáni nap is kell: annak az éjszakai köre az időszak utolsó estéjén indul
      const end = addDays(to, 1)
      const [carsRes, routesRes, shifts, checkins] = await Promise.all([
        supabase.from('cars').select('id, plate').eq('workspace_id', ws),
        supabase.from('route_names').select('id, code, sort_order').eq('workspace_id', ws),
        fetchAll((f, t) => supabase.from('shifts').select('work_date, car_id, round, is_box, driver_id, loader_id, trainee_id, route_id, car:cars(category:car_categories(box_sheet))')
          .eq('workspace_id', ws).gte('work_date', from).lte('work_date', end).order('id').range(f, t)),
        fetchAll((f, t) => supabase.from('check_ins').select('user_id, work_date')
          .eq('workspace_id', ws).gte('work_date', from).lte('work_date', end).order('id').range(f, t)),
      ])
      if (carsRes.error) throw carsRes.error
      if (routesRes.error) throw routesRes.error
      const rows: WorkLogShift[] = (shifts ?? []).map((s) => ({
        work_date: s.work_date, car_id: s.car_id, round: s.round, driver_id: s.driver_id, loader_id: s.loader_id, trainee_id: s.trainee_id, route_id: s.route_id,
        // a sorra mentett jelölés dönt (vegyes autó); az autó kategóriája csak tartalék
        is_box: s.is_box ?? !!(s.car as unknown as { category: { box_sheet: boolean } | null } | null)?.category?.box_sheet,
      }))
      const all = workLogRows(rows, checkins ?? []).filter((r) => r.day >= from && r.day <= to)
      const names = await resolveNames(all.map((r) => r.userId))
      return {
        // „nincs csekk” csak annál áll, aki az időszakban egyébként csekkol (aki nem használja az appot, annál minden soron ott állna)
        rows: all, names, checkinUsers: [...new Set((checkins ?? []).map((c) => c.user_id))],
        plates: Object.fromEntries((carsRes.data ?? []).map((c) => [c.id, c.plate])) as Record<string, string>,
        routes: (routesRes.data ?? []) as { id: string; code: string; sort_order: number | null }[],
      }
    },
  })

  const nameOf = (id: string) => data?.names[id] ?? '—'
  const plateOf = (id: string) => data?.plates[id] ?? '—'
  const routeOf = (id: string | null) => (id ? data?.routes.find((r) => r.id === id)?.code ?? '' : '')

  // A választók csak azt kínálják, ami az időszakban tényleg előfordul
  const options = useMemo(() => {
    const rows = data?.rows ?? []
    const names = data?.names ?? {}, plates = data?.plates ?? {}
    const people = [...new Set(rows.map((r) => r.userId))].map((id) => ({ id, label: names[id] ?? '—' })).sort((a, b) => a.label.localeCompare(b.label, 'hu'))
    const routeIds = new Set(rows.map((r) => r.routeId).filter(Boolean))
    const routes = (data?.routes ?? []).filter((r) => routeIds.has(r.id)).sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.code.localeCompare(b.code, 'hu'))
    const cars = [...new Set(rows.map((r) => r.carId))].map((id) => ({ id, plate: plates[id] ?? '—' })).sort((a, b) => a.plate.localeCompare(b.plate))
    return { people, routes, cars }
  }, [data])

  const list = useMemo(() => {
    if (!data) return [] as WorkLogRow[]
    const names = data.names
    return sortWorkLog(filterWorkLog(data.rows, { from, to, userId, area, routeId, carId }), (id) => names[id] ?? '—')
  }, [data, from, to, userId, area, routeId, carId])
  const sum = useMemo(() => workLogSummary(list), [list])
  const checkinUsers = useMemo(() => new Set(data?.checkinUsers ?? []), [data])
  const filtered = !!(userId || area || routeId || carId)

  // Megjelenítés: naponként csoportosítva; ha egy emberre szűrünk, a név nem ismétlődik minden sorban
  const groups = useMemo(() => {
    const out: { day: string; rows: WorkLogRow[] }[] = []
    for (const r of list.slice(0, shown)) {
      const last = out[out.length - 1]
      if (last && last.day === r.day) last.rows.push(r)
      else out.push({ day: r.day, rows: [r] })
    }
    return out
  }, [list, shown])

  function quick(kind: 'month' | 'prev' | 'week') {
    if (kind === 'week') { setFrom(addDays(today, -6)); setTo(today); return }
    const [y, m] = today.slice(0, 7).split('-').map(Number)
    const d = new Date(y, m - 1 + (kind === 'prev' ? -1 : 0), 1)
    const r = defaultRange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, today)
    setFrom(r.from); setTo(r.to)
  }

  async function download() {
    if (list.length === 0) return
    setBusy(true)
    try {
      const who = userId ? `_${nameOf(userId).replace(/\s+/g, '_')}` : ''
      await exportRowsToXlsx(`ki_mikor_hol_${from}_${to}${who}.xlsx`, 'Ki mikor hol dolgozott', workLogExportRows(list, { nameOf, plateOf, routeOf, today }))
    } catch (e) { toast.error('Az export nem sikerült: ' + errMsg(e, 'ismeretlen hiba')) }
    finally { setBusy(false) }
  }

  const chip = (active: boolean) => `badge ${active ? 'primary' : ''}`
  const chipStyle = { cursor: 'pointer', font: 'inherit', fontSize: 13, fontWeight: 700, minHeight: 36, padding: '6px 12px' } as const

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="card-title" style={{ margin: 0 }}><Icon name="users" />Ki mikor hol dolgozott{currentWorkspace?.name ? ` — ${currentWorkspace.name}` : ''}</div>
      <p className="tiny muted" style={{ margin: 0 }}>
        A beosztásból: melyik napon ki dolgozott, melyik területen (XL, Box éjszakai vagy reggeli kör), melyik járaton és autón.
        Az éjszakai kör az indulás estéjének napján áll.
      </p>

      <div className="grid-2">
        <div className="field">
          <label>Ettől</label>
          <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field">
          <label>Eddig</label>
          <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="chips">
        <button type="button" className="badge" style={chipStyle} onClick={() => quick('week')}>Utolsó 7 nap</button>
        <button type="button" className="badge" style={chipStyle} onClick={() => quick('month')}>Ez a hónap</button>
        <button type="button" className="badge" style={chipStyle} onClick={() => quick('prev')}>Előző hónap</button>
      </div>

      <div className="field">
        <label>Munkatárs</label>
        <PersonPicker value={userId} options={options.people} fallbackLabel={userId ? nameOf(userId) : undefined} placeholder="Mindenki — keresés név szerint…" onChange={setUserId} />
      </div>
      <div className="field">
        <label>Terület</label>
        <div className="chips">
          {AREAS.map(([v, label]) => (
            <button key={v || 'all'} type="button" className={chip(area === v)} style={chipStyle} aria-pressed={area === v} onClick={() => setArea(v)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="grid-2">
        <select className="select" aria-label="Járat" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">Minden járat</option>
          {options.routes.map((r) => <option key={r.id} value={r.id}>{r.code} járat</option>)}
        </select>
        <select className="select" aria-label="Autó" value={carId} onChange={(e) => setCarId(e.target.value)}>
          <option value="">Minden autó</option>
          {options.cars.map((c) => <option key={c.id} value={c.id}>{c.plate}</option>)}
        </select>
      </div>
      {filtered && (
        <button type="button" className="btn ghost sm auto" onClick={() => { setUserId(''); setArea(''); setRouteId(''); setCarId('') }}><Icon name="x" />Szűrők törlése</button>
      )}

      {!valid && <div className="alert error">Az időszak eleje nem lehet később, mint a vége.</div>}
      {isError && <div className="alert error">A lista nem tölthető be: {errMsg(error, 'ismeretlen hiba')}</div>}
      {valid && isLoading && <div className="tiny muted">Betöltés…</div>}

      {data && (
        <>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            {!userId && <span className="badge"><Icon name="users" />{sum.people} ember</span>}
            <span className="badge primary"><Icon name="calendar" />{sum.days} nap</span>
            {sum.xl > 0 && <span className="badge success">XL {sum.xl}</span>}
            {sum.night > 0 && <span className="badge warning">Éjszakai kör {sum.night}</span>}
            {sum.morning > 0 && <span className="badge warning">Reggeli kör {sum.morning}</span>}
          </div>
          {list.length === 0 && <div className="tiny muted">{filtered ? 'Ezzel a szűréssel nincs találat az időszakban.' : 'Ebben az időszakban nincs beosztás.'}</div>}
          {list.length > 0 && !list.some((r) => checkinUsers.has(r.userId)) && <div className="tiny muted">A lista a beosztásból számol. A listán szereplők közül az időszakban senki nem csekkolt be, ezért a becsekkolás itt nem látszik.</div>}

          <div className="wl-list">
            {groups.map((g) => (
              <div key={g.day} className="wl-day">
                <div className="wl-day-head"><span>{workLogDayLabel(g.day)}</span>{g.day > today && <span className="tiny muted">beosztva</span>}</div>
                {g.rows.map((r, i) => (
                  <div key={`${r.userId}|${r.carId}|${r.area}|${r.role}|${i}`} className="wl-row">
                    {!userId && <span className="wl-name">{nameOf(r.userId)}</span>}
                    <span className="wl-meta">
                      <span className={`badge ${r.area === 'xl' ? 'success' : 'warning'}`}>{AREA_LABEL[r.area]}{r.routeId ? ` · ${routeOf(r.routeId)}` : ''}</span>
                      <span className="tiny muted">{plateOf(r.carId)} · {ROLE_LABEL[r.role]}{checkinUsers.has(r.userId) && r.shiftDay < today && !r.checkedIn ? ' · nincs csekk' : ''}</span>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {list.length > shown && (
            <button type="button" className="btn ghost sm" onClick={() => setShown(shown + PAGE * 2)}>{list.length - shown <= PAGE * 2 ? `Még ${list.length - shown} sor` : `Még ${PAGE * 2} sor (${list.length - shown} van hátra)`}</button>
          )}
          <button type="button" className="btn secondary sm" disabled={list.length === 0 || busy} onClick={() => void download()}><Icon name="file-text" />Letöltés Excelbe ({list.length} sor)</button>
        </>
      )}
    </div>
  )
}
