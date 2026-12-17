import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { useWorkspace } from '../context/WorkspaceContext'
import { monthRange } from '../lib/payroll'
import { addDays, monthTitle } from '../lib/calendar'
import { resolveNames } from '../lib/names'
import { todayISO } from '../lib/labels'
import { exportRowsToXlsx } from '../lib/export'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import {
  AREA_LABEL, ROLE_LABEL, filterWorkLog, sortWorkLog, workLogByDay, workLogByPerson, workLogCalendar, workLogDayLabel, workLogExportRows, workLogRows, workLogSummary,
  type AreaFilter, type WorkArea, type WorkLogRow, type WorkLogShift,
} from '../lib/workLog'
import Icon from './Icon'
import PersonPicker from './PersonPicker'

const AREAS: [AreaFilter, string][] = [['', 'Mind'], ['xl', 'XL'], ['box', 'Box'], ['night', 'Éjszakai'], ['morning', 'Reggeli']]
const DAYS_PAGE = 7 // ennyi nap látszik egyszerre (a többi gombra jön)
const AREA_CLASS: Record<WorkArea, string> = { xl: 'xl', night: 'night', morning: 'morning' }
const AREA_HEAD: Record<WorkArea, string> = { xl: 'XL', night: 'Box · éjszakai kör', morning: 'Box · reggeli kör' }
const AREA_SHORT: Record<WorkArea, string> = { xl: 'XL', night: 'Éjszakai', morning: 'Reggeli' }
const WEEKDAYS = ['V', 'H', 'K', 'Sze', 'Cs', 'P', 'Szo']
const WEEKDAYS_MON = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V']
// '2026-11-29' → '11.29. V'
function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return `${day.slice(5, 7)}.${day.slice(8, 10)}. ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`
}
type View = 'days' | 'people'

// A hónap alapértelmezett időszaka: a hónap eleje → a hónap vége, de legfeljebb a mai nap
function defaultRange(ym: string, today: string): { from: string; to: string } {
  const r = monthRange(ym)
  const last = addDays(r.endExclusive, -1)
  return { from: r.start, to: r.start > today ? last : last < today ? last : today }
}

// „Ki mikor hol dolgozott”: szűrhető lista a beosztásból — időszak, ember, terület (XL / Box éjszakai / Box reggeli),
// járat és autó szerint; Excelbe letölthető. A nap a kör naptári napja (az éjszakai kör az indulás estéjén áll).
export default function WorkLogCard({ ym }: { ym: string }) {
  const { currentWorkspaceId } = useWorkspace()
  const today = todayISO()
  const [from, setFrom] = useState(() => defaultRange(ym, today).from)
  const [to, setTo] = useState(() => defaultRange(ym, today).to)
  const [userId, setUserId] = useState('')
  const [area, setArea] = useState<AreaFilter>('')
  const [routeId, setRouteId] = useState('')
  const [carId, setCarId] = useState('')
  const [shown, setShown] = useState(DAYS_PAGE)
  const [view, setView] = useState<View>('days')
  // egy emberre szűrve: naptár (alap) vagy lista; a naptárban kijelölt nap részletei alul
  const [personView, setPersonView] = useState<'cal' | 'list'>('cal')
  const [selDay, setSelDay] = useState('')
  const [busy, setBusy] = useState(false)

  // a lap hónap-léptetője ezt a kártyát is viszi (az időszak utána kézzel szűkíthető)
  useEffect(() => { const r = defaultRange(ym, today); setFrom(r.from); setTo(r.to) }, [ym, today])
  useEffect(() => { setShown(DAYS_PAGE); setSelDay('') }, [from, to, userId, area, routeId, carId])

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

  // Naponként: területenként, autónként egy sor (az egy autón dolgozók együtt); emberenként: összesítő sorok
  const dayGroups = useMemo(() => {
    if (!data) return []
    const names = data.names, plates = data.plates
    const rank = new Map([...data.routes].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.code.localeCompare(b.code, 'hu')).map((r, i) => [r.id, i]))
    return workLogByDay(list, { nameOf: (id) => names[id] ?? '—', plateOf: (id) => plates[id] ?? '—', routeRank: (id) => (id ? rank.get(id) ?? 998 : 999) })
  }, [data, list])
  const calendar = useMemo(() => (userId ? workLogCalendar(list, from, to) : []), [userId, list, from, to])
  const selRows = useMemo(() => (selDay ? sortWorkLog(list.filter((r) => r.day === selDay), () => '') : []), [list, selDay])
  const people = useMemo(() => {
    const names = data?.names ?? {}
    return workLogByPerson(list, (id) => names[id] ?? '—')
  }, [data, list])
  // a gyorsgombok közül melyik időszak van épp beállítva
  const quickRange = (kind: 'month' | 'prev' | 'week') => {
    if (kind === 'week') return { from: addDays(today, -6), to: today }
    const [y, m] = today.slice(0, 7).split('-').map(Number)
    const d = new Date(y, m - 1 + (kind === 'prev' ? -1 : 0), 1)
    return defaultRange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, today)
  }
  const isQuick = (kind: 'month' | 'prev' | 'week') => { const r = quickRange(kind); return r.from === from && r.to === to }
  function quick(kind: 'month' | 'prev' | 'week') { const r = quickRange(kind); setFrom(r.from); setTo(r.to) }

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
  const chipStyle = { cursor: 'pointer', font: 'inherit', fontSize: 13, fontWeight: 700, minHeight: 36, padding: '6px 9px' } as const

  const noCheck = (m: { userId: string; shiftDay: string; checkedIn: boolean }) => checkinUsers.has(m.userId) && m.shiftDay < today && !m.checkedIn
  const visibleDays = dayGroups.slice(0, shown)

  return (
    <div className="card stack wl" style={{ gap: 12 }}>
      <div>
        <div className="card-title" style={{ margin: 0 }}><Icon name="users" />Ki mikor hol dolgozott</div>
        <div className="tiny muted" style={{ marginTop: 4 }}>A beosztásból számol. Az éjszakai kör az indulás estéjének napján áll.</div>
      </div>

      {/* Szűrők: egy tömbben, telefonon két oszlop, széles képernyőn egy sor */}
      <div className="wl-filters">
        <div className="field"><label>Ettől</label><input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label>Eddig</label><input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field wl-wide">
          <label>Munkatárs</label>
          <PersonPicker value={userId} options={options.people} fallbackLabel={userId ? nameOf(userId) : undefined} placeholder="Mindenki (keresés név szerint)" onChange={setUserId} />
        </div>
        <div className="wl-chips wl-full">
          <button type="button" className={chip(isQuick('week'))} style={chipStyle} onClick={() => quick('week')}>7 nap</button>
          <button type="button" className={chip(isQuick('month'))} style={chipStyle} onClick={() => quick('month')}>Ez a hónap</button>
          <button type="button" className={chip(isQuick('prev'))} style={chipStyle} onClick={() => quick('prev')}>Előző hónap</button>
        </div>
        <div className="wl-chips wl-full" role="group" aria-label="Terület">
          {AREAS.map(([v, label]) => (
            <button key={v || 'all'} type="button" className={chip(area === v)} style={chipStyle} aria-pressed={area === v} onClick={() => setArea(v)}>{label}</button>
          ))}
        </div>
        <select className="select" aria-label="Járat" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">Minden járat</option>
          {options.routes.map((r) => <option key={r.id} value={r.id}>{r.code} járat</option>)}
        </select>
        <select className="select" aria-label="Autó" value={carId} onChange={(e) => setCarId(e.target.value)}>
          <option value="">Minden autó</option>
          {options.cars.map((c) => <option key={c.id} value={c.id}>{c.plate}</option>)}
        </select>
      </div>

      {!valid && <div className="alert error">Az időszak eleje nem lehet később, mint a vége.</div>}
      {isError && <div className="alert error">A lista nem tölthető be: {errMsg(error, 'ismeretlen hiba')}</div>}
      {valid && isLoading && <div className="tiny muted">Betöltés…</div>}

      {data && (
        <>
          {/* Összesítő: nagy számok egy sorban */}
          <div className="wl-stats">
            {!userId && <div><div className="num num-lg">{sum.people}</div><div className="tiny muted">ember</div></div>}
            <div><div className="num num-lg">{sum.days}</div><div className="tiny muted">{userId ? 'nap' : 'fő×nap'}</div></div>
            <div className="wl-xl"><div className="num num-lg">{sum.xl}</div><div className="tiny muted">XL nap</div></div>
            <div className="wl-night"><div className="num num-lg">{sum.night}</div><div className="tiny muted">éjszakai</div></div>
            <div className="wl-morning"><div className="num num-lg">{sum.morning}</div><div className="tiny muted">reggeli</div></div>
          </div>

          <div className="between" style={{ gap: 8, flexWrap: 'wrap' }}>
            {!userId ? (
              <div className="tabs compact" style={{ margin: 0, flex: '1 1 220px', maxWidth: 380 }}>
                <button type="button" className={view === 'days' ? 'active' : ''} onClick={() => setView('days')}><Icon name="calendar" size={16} />Naponként</button>
                <button type="button" className={view === 'people' ? 'active' : ''} onClick={() => setView('people')}><Icon name="users" size={16} />Emberenként</button>
              </div>
            ) : (
              <div className="tabs compact" style={{ margin: 0, flex: '1 1 220px', maxWidth: 380 }}>
                <button type="button" className={personView === 'cal' ? 'active' : ''} onClick={() => setPersonView('cal')}><Icon name="calendar" size={16} />Naptár</button>
                <button type="button" className={personView === 'list' ? 'active' : ''} onClick={() => setPersonView('list')}><Icon name="file-text" size={16} />Lista</button>
              </div>
            )}
            {filtered && <button type="button" className="btn ghost sm auto" onClick={() => { setUserId(''); setArea(''); setRouteId(''); setCarId('') }}><Icon name="x" />Szűrők törlése</button>}
          </div>

          {list.length === 0 && <div className="tiny muted">{filtered ? 'Ezzel a szűréssel nincs találat az időszakban.' : 'Ebben az időszakban nincs beosztás.'}</div>}

          {/* Emberenként: kinek hány napja volt és hol — koppintásra az ember napjai jönnek */}
          {!userId && view === 'people' && list.length > 0 && (
            <div className="wl-people">
              <div className="wl-person wl-person-head">
                <span>Név</span><span>XL</span><span>Éjsz.</span><span>Regg.</span><span>Nap</span><span />
              </div>
              {people.map((p) => (
                <button key={p.userId} type="button" className="wl-person" onClick={() => setUserId(p.userId)} title="Napjai részletesen">
                  <span className="wl-name">{p.name}</span>
                  <span className={p.xl > 0 ? 'num wl-c-xl' : 'muted'}>{p.xl || '–'}</span>
                  <span className={p.night > 0 ? 'num wl-c-night' : 'muted'}>{p.night || '–'}</span>
                  <span className={p.morning > 0 ? 'num wl-c-box' : 'muted'}>{p.morning || '–'}</span>
                  <span className="num">{p.days}</span>
                  <Icon name="chevron-right" size={16} />
                </button>
              ))}
            </div>
          )}

          {/* Egy ember, naptár: egy hónap egy rács — naponta a körök jelölve; koppintásra a nap részletei */}
          {userId && personView === 'cal' && list.length > 0 && (
            <>
              <div className="wl-legend tiny muted">
                <span><i className="wl-pill wl-p-morning">Regg. <b>G</b></i>reggeli kör, G járat</span>
                <span><i className="wl-pill wl-p-night">Éjsz. <b>G</b></i>éjszakai kör, G járat</span>
                <span><i className="wl-pill wl-p-xl">XL</i>XL nap</span>
              </div>
              <div className="wl-cals">
                {calendar.map((m) => (
                  <div key={m.ym} className="wl-cal">
                    <div className="wl-cal-title">{nameOf(userId)} <span className="muted" style={{ fontWeight: 600 }}>· {monthTitle(m.ym)}</span></div>
                    <div className="wl-cal-grid wl-cal-dow">{WEEKDAYS_MON.map((d) => <span key={d}>{d}</span>)}</div>
                    {m.weeks.map((w, wi) => (
                      <div key={wi} className="wl-cal-grid">
                        {w.map((c, ci) => {
                          if (!c) return <span key={ci} className="wl-cell wl-cell-empty" />
                          const has = c.items.length > 0
                          return (
                            <button key={c.day} type="button" disabled={!has}
                              className={`wl-cell${c.inRange ? '' : ' wl-cell-out'}${has ? ' wl-cell-on' : ''}${c.day === today ? ' wl-cell-today' : ''}${c.day === selDay ? ' wl-cell-sel' : ''}`}
                              aria-label={`${workLogDayLabel(c.day)}${has ? ': ' + c.items.map((r) => `${AREA_LABEL[r.area]}${r.routeId ? ' ' + routeOf(r.routeId) : ''}`).join(', ') : ''}`}
                              onClick={() => setSelDay(c.day === selDay ? '' : c.day)}>
                              <span className="wl-cell-num">{Number(c.day.slice(8))}</span>
                              {c.items.map((r) => (
                                <i key={`${r.area}|${r.carId}|${r.role}`} className={`wl-pill wl-p-${r.area}${r.day > today ? ' wl-p-future' : ''}${r.role === 'trainee' ? ' wl-p-trainee' : ''}${routeOf(r.routeId).length > 1 ? ' wl-p-wide' : ''}`}>
                                  {r.area === 'xl' ? 'XL' : (
                                    <>
                                      {/* a felirat hossza a naptár szélességéhez igazodik (index.css, wlcal) */}
                                      <span className="wl-pl-short">{r.area === 'night' ? 'Éjsz.' : 'Regg.'}</span>
                                      <span className="wl-pl-long">{r.area === 'night' ? 'Éjszakai ·' : 'Reggeli ·'}</span>
                                      <span className="wl-pl-full">{r.area === 'night' ? 'Éjszakai kör ·' : 'Reggeli kör ·'}</span>
                                      {' '}<b>{routeOf(r.routeId) || '?'}</b><span className="wl-pl-full"> járat</span>
                                    </>
                                  )}
                                </i>
                              ))}
                            </button>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              {selDay && selRows.length > 0 ? (
                <div className="wl-daydetail">
                  <strong className="small">{workLogDayLabel(selDay)}</strong>
                  {selRows.map((r) => (
                    <div key={`${r.area}|${r.carId}|${r.role}`} className="wl-line">
                      <span className={`badge wl-b-${r.area}`}>{AREA_LABEL[r.area]}{r.routeId ? ` · ${routeOf(r.routeId)}` : ''}</span>
                      <span className="tiny muted wl-end">{ROLE_LABEL[r.role]} · {plateOf(r.carId)}{noCheck(r) ? ' · nincs csekk' : ''}{r.day > today ? ' · beosztva' : ''}</span>
                    </div>
                  ))}
                </div>
              ) : <div className="tiny muted">Koppints egy napra: járat, autó, szerep.{list.some((r) => r.role === 'trainee') ? ' A szaggatott keret betanuló napot jelöl.' : ''}</div>}
            </>
          )}

          {/* Egy ember, lista: soronként egy nap / kör */}
          {userId && personView === 'list' && list.length > 0 && (
            <div className="wl-table">
              {list.map((r, i) => (
                <div key={`${r.day}|${r.area}|${r.carId}|${r.role}`} className="wl-line wl-line-dated">
                  <span className="wl-date">{i > 0 && list[i - 1].day === r.day ? '' : shortDay(r.day)}</span>
                  <span className={`badge wl-b-${r.area}`}>{AREA_SHORT[r.area]}{r.routeId ? ` · ${routeOf(r.routeId)}` : ''}</span>
                  <span className="tiny muted wl-end">{r.role !== 'driver' ? `${ROLE_LABEL[r.role]} · ` : ''}{plateOf(r.carId)}{noCheck(r) ? ' · nincs csekk' : ''}{r.day > today ? ' · beosztva' : ''}</span>
                </div>
              ))}
            </div>
          )}

          {/* Naponként: a nap egy blokk, benne területenként az autók — egy autó egy sor */}
          {!userId && view === 'days' && list.length > 0 && (
            <>
              <div className="wl-list">
                {visibleDays.map((g) => (
                  <div key={g.day} className="wl-day">
                    <div className="wl-day-head"><span>{workLogDayLabel(g.day)}</span>{g.day > today && <span className="tiny muted">beosztva</span>}</div>
                    {g.areas.map((a) => (
                      <div key={a.area} className={`wl-area wl-${AREA_CLASS[a.area]}`}>
                        <div className="wl-area-head">{AREA_HEAD[a.area]}</div>
                        {a.crews.map((c) => (
                          <div key={`${c.carId}|${c.routeId ?? ''}`} className="wl-crew">
                            {a.area !== 'xl' && <span className="wl-route">{routeOf(c.routeId) || '?'}</span>}
                            <span className="wl-crew-names">
                              {c.members.map((m, i) => (
                                <span key={`${m.userId}|${m.role}`} className="wl-member">
                                  {nameOf(m.userId)}
                                  {m.role !== 'driver' && <span className="tiny muted"> {ROLE_LABEL[m.role]}</span>}
                                  {noCheck(m) && <span className="tiny muted"> · nincs csekk</span>}
                                  {i < c.members.length - 1 && <span className="muted">,&nbsp;</span>}
                                </span>
                              ))}
                            </span>
                            <span className="tiny muted wl-plate">{plateOf(c.carId)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              {dayGroups.length > shown && (
                <button type="button" className="btn ghost sm" onClick={() => setShown(shown + DAYS_PAGE * 2)}>Korábbi napok ({dayGroups.length - shown} nap van hátra)</button>
              )}
            </>
          )}

          {list.length > 0 && !list.some((r) => checkinUsers.has(r.userId)) && <div className="tiny muted">A listán szereplők közül az időszakban senki nem csekkolt be, ezért a becsekkolás itt nem látszik.</div>}
          <button type="button" className="btn secondary sm" disabled={list.length === 0 || busy} onClick={() => void download()}><Icon name="file-text" />Letöltés Excelbe ({list.length} sor)</button>
        </>
      )}
    </div>
  )
}
