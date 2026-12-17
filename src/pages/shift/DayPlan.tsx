import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useWorkspace } from '../../context/WorkspaceContext'
import { useMembers } from '../../hooks/useMembers'
import { useCars } from '../../hooks/useCars'
import { useCarCategories } from '../../hooks/useCarCategories'
import { useRoutes } from '../../hooks/useRoutes'
import { useRealtimeInvalidate } from '../../hooks/useRealtime'
import PersonPicker from '../../components/PersonPicker'
import ConfirmButton from '../../components/ConfirmButton'
import Icon from '../../components/Icon'
import { todayISO, memberLabel } from '../../lib/labels'
import { addDays, crewSizeFor, groupByCategory } from '../../lib/calendar'
import { errMsg } from '../../lib/errors'
import { toast } from '../../lib/toast'
import { linkedMorningEdit, nextShiftValues, routePairs, type ShiftField, type ShiftPeople } from '../../lib/shiftCell'
import { saveShiftCell, shiftSaveError } from '../../lib/shiftSave'
import { NIGHT_START, MORNING_START } from '../../lib/payroll'
import { conflictKey, crewConflicts, dayNameOf, pickBoxCar, scheduleMessage, scheduleWarnings, sortRoutes, usualXlCars, warningLine, type PlanShift, type TimeBand } from '../../lib/dayPlan'
import { routeLiveOn } from '../../lib/routeValidity'

// ---- NAPI NÉZET: egy beosztás-nap, ahogy a csoportba is kimegy („Beosztás 12.02”) ----
// Fent az XL párosok (aznap dolgoznak), alatta a Box-műszak JÁRAT szerint: az éjszakai kör az előző este indul,
// és aki viszi, a reggelit is megkapja. A vezető a másnapot délután írja meg — ezért alapból a holnap nyílik.
interface BoxRow { key: string; carId: string | null; night?: PlanShift; morning?: PlanShift; slotRoute?: string }
const people = (s: PlanShift | undefined | null): ShiftPeople | null =>
  (s ? { driver_id: s.driver_id, loader_id: s.loader_id, trainee_id: s.trainee_id, route_id: s.route_id } : null)
const dm = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.`

export default function DayPlan({ initialDay }: { initialDay?: string }) {
  const { profile } = useAuth()
  const { currentWorkspaceId } = useWorkspace()
  const qc = useQueryClient()
  const today = todayISO()
  const [day, setDay] = useState(() => initialDay && /^\d{4}-\d{2}-\d{2}$/.test(initialDay) ? initialDay : addDays(today, 1))
  useEffect(() => { if (initialDay && /^\d{4}-\d{2}-\d{2}$/.test(initialDay)) setDay(initialDay) }, [initialDay])
  const eve = addDays(day, -1)

  const { data: members } = useMembers()
  const { data: cars } = useCars()
  const { data: categories } = useCarCategories()
  const { data: routes } = useRoutes()
  const activeRoutes = useMemo(() => sortRoutes((routes ?? []).filter((r) => routeLiveOn(r, day))), [routes, day]) // csak az ezen a napon érvényes járatok
  const slotRoutes = useMemo(() => activeRoutes.filter((r) => !r.is_relief), [activeRoutes])
  const routeCode = (id: string | null | undefined) => (routes ?? []).find((r) => r.id === id)?.code ?? null

  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [extraRows, setExtraRows] = useState(0)
  const [addedXl, setAddedXl] = useState<string[]>([])
  // a listáról levett (üres) XL autók — csak erre a megnyitásra; ha van rajta beosztás, úgyis látszik
  const [hiddenXl, setHiddenXl] = useState<string[]>([])
  // a listáról levett üres járat-sorok (pl. aznap nem megy a J) — csak erre a megnyitásra
  const [hiddenSlots, setHiddenSlots] = useState<string[]>([])
  const [traineeMode, setTraineeMode] = useState(false)
  useEffect(() => { setExtraRows(0); setAddedXl([]); setHiddenXl([]); setHiddenSlots([]); setError(null) }, [day])

  useRealtimeInvalidate(currentWorkspaceId, ['shifts'], [['shift-day']])
  // A nap sorai + az előző három hét (ebből jön: ki melyik autóval szokott menni, a járat-párok, a szokásos XL autók)
  const { data: recent, isLoading } = useQuery({
    queryKey: ['shift-day', currentWorkspaceId, day],
    enabled: !!currentWorkspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('shifts').select('id, car_id, work_date, round, driver_id, loader_id, trainee_id, route_id, is_box')
        .eq('workspace_id', currentWorkspaceId!).gte('work_date', addDays(day, -21)).lte('work_date', day)
      if (error) throw error
      return (data ?? []) as (PlanShift & { id: string })[]
    },
  })
  const dayRows = useMemo(() => (recent ?? []).filter((s) => s.work_date === day), [recent, day])

  const carById = useMemo(() => new Map((cars ?? []).map((c) => [c.id, c])), [cars])
  const catById = useMemo(() => new Map((categories ?? []).map((k) => [k.id, k])), [categories])
  const plateOf = (id: string) => carById.get(id)?.plate ?? '?'
  const isBoxCar = (id: string) => { const c = carById.get(id); return !!(c?.category_id && catById.get(c.category_id)?.box_sheet) }
  const isMixed = (id: string) => { const c = carById.get(id); return !!c && !(c.category_id && catById.has(c.category_id)) }
  const crewOf = (id: string) => crewSizeFor(cars, categories, id)
  const boxCarIds = useMemo(() => (cars ?? []).filter((c) => c.active && c.category_id && catById.get(c.category_id)?.box_sheet)
    .sort((a, b) => a.plate.localeCompare(b.plate)).map((c) => c.id), [cars, catById])
  const nameMap = useMemo(() => new Map((members ?? []).map((m) => [m.id, m.full_name || m.email || '—'])), [members])
  const nameOf = (id: string) => nameMap.get(id) ?? 'Ismeretlen'
  const memberOptions = useMemo(() => (members ?? []).map((m) => ({ id: m.id, label: memberLabel(m) })).sort((a, b) => a.label.localeCompare(b.label, 'hu')), [members])
  const pairHints = useMemo(() => routePairs(recent ?? []), [recent])

  // ---- Box sorok: autónként egy műszak (éjszakai + reggeli), az éjszakai járat sorrendjében; a még ki nem
  // osztott járatoknak üres sor ----
  const boxRows = useMemo<BoxRow[]>(() => {
    const byCar = new Map<string, BoxRow>()
    for (const s of dayRows) {
      if (!s.is_box) continue
      const r = byCar.get(s.car_id) ?? { key: s.car_id, carId: s.car_id }
      if ((s.round ?? 1) === 2) r.morning = s; else r.night = s
      byCar.set(s.car_id, r)
    }
    const order = new Map(activeRoutes.map((r, i) => [r.id, i]))
    const rank = (r: BoxRow) => (r.night ? 0 : 1000) + (order.get((r.night ?? r.morning)?.route_id ?? '') ?? 500)
    const rows = [...byCar.values()].sort((a, b) => rank(a) - rank(b) || plateOf(a.carId!).localeCompare(plateOf(b.carId!)))
    const taken = new Set(rows.map((r) => r.night?.route_id).filter(Boolean))
    const empty: BoxRow[] = slotRoutes.filter((r) => !taken.has(r.id) && !hiddenSlots.includes(r.id)).map((r) => ({ key: `slot-${r.id}`, carId: null, slotRoute: r.id }))
    const extra: BoxRow[] = Array.from({ length: extraRows }, (_, i) => ({ key: `extra-${i}`, carId: null }))
    // sorrend: a járatok sorrendjében vegyesen (kitöltött és üres), a járat nélküli és a plusz sorok a végén
    const all = [...rows, ...empty].sort((a, b) => {
      const ra = a.slotRoute ? order.get(a.slotRoute) ?? 500 : rank(a), rb = b.slotRoute ? order.get(b.slotRoute) ?? 500 : rank(b)
      return ra - rb
    })
    return [...all, ...extra]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayRows, activeRoutes, slotRoutes, extraRows, hiddenSlots, carById])

  // ---- XL sorok: a napon szereplő és a szokásos (utóbbi két hét) XL autók ----
  const xlCarIds = useMemo(() => {
    const ids = new Set<string>([...usualXlCars(day, recent ?? []), ...addedXl])
    for (const s of dayRows) if (!s.is_box) ids.add(s.car_id)
    // ami ma Box-ban megy (vegyes autó), az nem XL sor
    for (const s of dayRows) if (s.is_box) ids.delete(s.car_id)
    return [...ids].filter((id) => { const c = carById.get(id); const used = dayRows.some((s) => s.car_id === id); return !!c && (used || (c.active && !hiddenXl.includes(id))) })
      .sort((a, b) => plateOf(a).localeCompare(plateOf(b)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent, dayRows, addedXl, hiddenXl, carById, day])
  // Üres XL autó levétele a listáról (a tévedésből hozzáadott vagy aznap nem használt autó)
  const hideXl = (carId: string) => { setAddedXl((p) => p.filter((x) => x !== carId)); setHiddenXl((p) => [...p.filter((x) => x !== carId), carId]) }
  const xlRow = (carId: string) => dayRows.find((s) => s.car_id === carId && !s.is_box && (s.round ?? 1) === 1)

  // Ugyanaz az ember EGYSZERRE több autón → piros keret (az éjszakai és a reggeli kör között lehet autót váltani)
  const dup = useMemo(() => new Set(crewConflicts(dayRows).keys()), [dayRows])
  // A körben más autónál már kiosztott járatok
  const takenBy = (round: number, exceptCar: string | null) => new Map(dayRows.filter((s) => s.is_box && (s.round ?? 1) === round && s.route_id && s.car_id !== exceptCar).map((s) => [s.route_id!, plateOf(s.car_id)]))

  const warnings = useMemo(() => scheduleWarnings(dayRows, { routes: routes ?? [], nameOf, plateOf, crewOf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayRows, routes, nameMap, carById, categories])
  const message = useMemo(() => scheduleMessage(day, dayRows, { routes: routes ?? [], nameOf, plateOf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, dayRows, routes, nameMap, carById])

  async function run(key: string, fn: () => Promise<void>) {
    if (!currentWorkspaceId || !profile) return
    setBusy(key); setError(null)
    try { await fn() } catch (e) { setError(shiftSaveError(errMsg(e, 'Mentési hiba'))) } finally {
      await Promise.all([qc.invalidateQueries({ queryKey: ['shift-day'] }), qc.invalidateQueries({ queryKey: ['shift-week'] }), qc.invalidateQueries({ queryKey: ['shift-cal'] })])
      setBusy(null)
    }
  }
  const save = (carId: string, round: number, field: ShiftField, value: string, extra: Partial<ShiftPeople> | undefined, box: boolean) =>
    saveShiftCell({ carId, date: day, round, field, value, extra, isBox: isMixed(carId) ? box : undefined, ws: currentWorkspaceId!, uid: profile!.id })

  // Az autó a sorhoz: ha még nincs, az ember szokásos Box-autója (vagy az első szabad)
  function carFor(row: BoxRow, userId: string): string {
    if (row.carId) return row.carId
    const id = pickBoxCar(userId, day, recent ?? [], boxCarIds)
    if (!id) throw new Error('Nincs szabad Box-autó erre a műszakra — előbb vegyél fel egyet az Autók oldalon, vagy szabadíts fel egy sort.')
    return id
  }
  const hintFor = (carId: string) => (nightRoute: string) => {
    const to = pairHints.get(nightRoute)
    return to && activeRoutes.some((r) => r.id === to) && !takenBy(2, carId).has(to) ? to : null
  }

  // Éjszakai kör szerkesztése — a másnap reggeli magától követi (ugyanaz az ember, betanuló, járat-pár)
  const editNight = (row: BoxRow, field: ShiftField, value: string) => run(row.key, async () => {
    if (!row.carId && (field !== 'driver_id' || !value)) throw new Error('Előbb válaszd ki, ki viszi az éjszakai kört.')
    const carId = carFor(row, value)
    // ha az ember autóján a műszakban már van sor (pl. a reggelit már viszi), ahhoz a sorhoz írunk
    const nightBefore = people(row.night ?? dayRows.find((s) => s.car_id === carId && s.is_box && (s.round ?? 1) === 1))
    const morning = people(row.morning ?? dayRows.find((s) => s.car_id === carId && s.is_box && (s.round ?? 1) === 2))
    const extra = field === 'driver_id' && value && row.slotRoute ? { route_id: row.slotRoute } : undefined
    await save(carId, 1, field, value, extra, true)
    const after = nextShiftValues(nightBefore, field, value, extra)
    const hint = hintFor(carId)
    const link = linkedMorningEdit(nightBefore, morning, field, value, hint)
    if (!link) return
    // új reggeli sorral a járat-pár is megy
    const pair = link.field === 'driver_id' && link.value && !morning?.route_id && after.route_id ? hint(after.route_id) : null
    await save(carId, 2, link.field, link.value, pair ? { ...link.extra, route_id: pair } : link.extra, true)
  })
  const editMorning = (row: BoxRow, field: ShiftField, value: string) => run(row.key, async () => {
    if (!row.carId && (field !== 'driver_id' || !value)) throw new Error('Előbb válaszd ki, ki viszi a reggeli kört.')
    await save(carFor(row, value), 2, field, value, undefined, true)
  })
  // Betanuló: az éjszakaira kerül (onnan megy tovább a reggelire); ha csak reggeli kör van, arra
  const editTrainee = (row: BoxRow, value: string) => (row.night ? editNight(row, 'trainee_id', value) : editMorning(row, 'trainee_id', value))
  const changeCar = (row: BoxRow, toId: string) => run(row.key, async () => {
    const ids = [row.night?.id, row.morning?.id].filter((x): x is string => !!x)
    if (ids.length === 0) return
    const { error } = await supabase.from('shifts').update({ car_id: toId }).in('id', ids)
    if (error) throw error
  })
  const removeRow = (row: BoxRow) => run(row.key, async () => {
    const ids = [row.night?.id, row.morning?.id].filter((x): x is string => !!x)
    if (ids.length === 0) return
    const { error } = await supabase.from('shifts').delete().in('id', ids)
    if (error) throw error
  })
  const removeXl = (carId: string) => run(`xl-${carId}`, async () => {
    const ids = dayRows.filter((x) => x.car_id === carId && !x.is_box).map((x) => x.id)
    if (ids.length === 0) return
    const { error } = await supabase.from('shifts').delete().in('id', ids)
    if (error) throw error
  })
  const editXl = (carId: string, field: ShiftField, value: string) => run(`xl-${carId}`, () => save(carId, 1, field, value, undefined, false))

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message)
      toast.success('A beosztás szövege a vágólapon — illeszd be a csoportba.')
    } catch {
      toast.error('A másolás nem sikerült — jelöld ki a szöveget lent, és másold kézzel.')
    }
  }

  const freeBoxCars = (row: BoxRow) => boxCarIds.filter((id) => id === row.carId || !dayRows.some((s) => s.car_id === id))
  const routeSelect = (value: string | null | undefined, round: number, carId: string | null, disabled: boolean, onChange: (v: string) => void, title: string) => {
    const taken = takenBy(round, carId)
    return (
      <select className="select dp-route" value={value ?? ''} disabled={disabled} title={title} aria-label={title} onChange={(e) => onChange(e.target.value)}>
        <option value="">–</option>
        {activeRoutes.map((r) => { const by = taken.get(r.id); return <option key={r.id} value={r.id} disabled={!!by}>{by ? `${r.code} (${by})` : r.code}</option> })}
        {value && !activeRoutes.some((r) => r.id === value) && <option value={value}>{routeCode(value) ?? '?'}</option>}
      </select>
    )
  }
  const picker = (value: string | null | undefined, placeholder: string, disabled: boolean, onChange: (id: string) => void, band: TimeBand = 'day') => {
    const clash = !!value && dup.has(conflictKey(day, band, value))
    return (
    <PersonPicker value={value ?? ''} options={memberOptions} placeholder={placeholder} disabled={disabled}
      danger={clash} title={clash ? 'Ütközés: ugyanabban az időben másik autón is szerepel!' : placeholder}
      fallbackLabel={value && members && !nameMap.has(value) ? 'Ismeretlen — letiltva' : undefined}
      onChange={onChange} />
    )
  }

  const isTomorrow = day === addDays(today, 1), isToday = day === today
  const anyTrainee = dayRows.some((s) => !!s.trainee_id)
  const showTrainee = traineeMode || anyTrainee

  return (
    <div className="card stack">
      <div className="between">
        <button className="icon-btn" aria-label="Előző nap" onClick={() => setDay(addDays(day, -1))}><Icon name="chevron-left" /></button>
        <div style={{ textAlign: 'center' }}>
          <div className="card-title" style={{ margin: 0, justifyContent: 'center' }}>Beosztás: {dayNameOf(day)}, {dm(day)}{isToday ? ' · ma' : isTomorrow ? ' · holnap' : ''}</div>
        </div>
        <button className="icon-btn" aria-label="Következő nap" onClick={() => setDay(addDays(day, 1))}><Icon name="chevron-right" /></button>
      </div>
      <div className="btn-grid">
        <button className={`btn sm ${isToday ? '' : 'secondary'}`} onClick={() => setDay(today)}>Ma</button>
        <button className={`btn sm ${isTomorrow ? '' : 'secondary'}`} onClick={() => setDay(addDays(today, 1))}>Holnap</button>
      </div>

      {error && <div className="alert error">{error}</div>}
      {warnings.length > 0 && (
        <div className="alert warn stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6 }}><Icon name="alert-triangle" size={16} />Nézd meg ({warnings.length}):</div>
          {warnings.map((w, i) => <div key={i} className="small" style={{ fontWeight: 500 }}>{warningLine(w)}</div>)}
        </div>
      )}
      {isLoading && <div className="tiny muted">Betöltés…</div>}

      {/* ---- XL ---- */}
      <div className="dp-sec">
        <div className="dp-head"><Icon name="truck" size={16} />XL — {dayNameOf(day)}</div>
        {xlCarIds.length === 0 && <div className="tiny muted">Nincs XL autó ezen a napon. Adj hozzá egyet lent.</div>}
        {xlCarIds.map((carId) => {
          const s = xlRow(carId)
          const b = busy === `xl-${carId}`
          const crew = isMixed(carId) ? 2 : crewOf(carId)
          return (
            <div key={carId} className="dp-row" style={{ opacity: b ? 0.6 : 1 }}>
              <div className="dp-plate">{plateOf(carId)}</div>
              <div className="dp-fields">
                {picker(s?.driver_id, 'Sofőr', b, (id) => void editXl(carId, 'driver_id', id))}
                {(crew === 2 || s?.loader_id) && picker(s?.loader_id, 'Rakodó', b, (id) => void editXl(carId, 'loader_id', id))}
                {(showTrainee || s?.trainee_id) && picker(s?.trainee_id, 'Betanuló', b, (id) => void editXl(carId, 'trainee_id', id))}
                {/* a törlés ugyanott van, mint a Box-soroknál: a sor alján, jobbra */}
                <div className="dp-foot" style={{ justifyContent: 'flex-end' }}>
                  {s
                    ? <ConfirmButton className="link-btn tiny" confirmLabel="Biztos? Sor törlése" disabled={b} onConfirm={() => void removeXl(carId)}>sor törlése</ConfirmButton>
                    : <button type="button" className="link-btn tiny" title="Üres sor levétele a listáról" onClick={() => hideXl(carId)}>sor levétele</button>}
                </div>
              </div>
            </div>
          )
        })}
        <select className="select dp-add" value="" onChange={(e) => { const id = e.target.value; if (id) { setHiddenXl((p) => p.filter((x) => x !== id)); setAddedXl((p) => [...p.filter((x) => x !== id), id]) } }}>
          <option value="">+ XL autó hozzáadása…</option>
          {groupByCategory((cars ?? []).filter((c) => c.active && !isBoxCar(c.id) && !xlCarIds.includes(c.id) && !dayRows.some((s) => s.car_id === c.id)), categories).map((g) => (
            <optgroup key={g.name} label={g.name}>{g.cars.map((c) => <option key={c.id} value={c.id}>{c.plate}{c.label ? ` · ${c.label}` : ''}</option>)}</optgroup>
          ))}
        </select>
      </div>

      {/* ---- Box ---- */}
      <div className="dp-sec">
        <div className="dp-head"><Icon name="package" size={16} />Box — járatonként</div>
        <div className="tiny muted">
          Az éjszakai kör <strong>{dayNameOf(eve)} este {NIGHT_START}</strong> körül indul, a reggeli <strong>{dayNameOf(day)} {MORNING_START}</strong>-kor.
          Elég az éjszakaira beírni az embert: a reggelit is ő kapja. Ha a reggelit más viszi, írd át a reggeli sort.
        </div>
        {boxRows.map((row) => {
          const b = busy === row.key
          const n = row.night, m = row.morning
          const nightCode = routeCode(n?.route_id ?? row.slotRoute)
          const linked = !!n?.driver_id && m?.driver_id === n.driver_id
          const trainee = n?.trainee_id ?? m?.trainee_id ?? null
          return (
            <div key={row.key} className="dp-row box" style={{ opacity: b ? 0.6 : 1 }}>
              <div className="dp-badge" title="Az éjszakai kör járata">{nightCode ?? '–'}</div>
              <div className="dp-fields">
                <div className="dp-line">
                  <label title="Éjszakai kör"><Icon name="moon" size={14} /><span className="dp-lbl">Éjszakai</span></label>
                  {picker(n?.driver_id, 'Éjszakára', b, (id) => void editNight(row, 'driver_id', id), 'night')}
                  {routeSelect(n?.route_id ?? (n ? null : row.slotRoute), 1, row.carId, b || !n, (v) => void editNight(row, 'route_id', v), 'Éjszakai járat')}
                </div>
                <div className="dp-line">
                  <label title={linked ? 'Reggeli kör — az éjszakai kör embere viszi tovább' : 'Reggeli kör'}><Icon name="sun" size={14} /><span className="dp-lbl">Reggeli</span>{linked && <Icon name="arrow-left" size={12} className="wk-slot-link" />}</label>
                  {picker(m?.driver_id, 'Reggelre', b, (id) => void editMorning(row, 'driver_id', id))}
                  {routeSelect(m?.route_id, 2, row.carId, b || !m, (v) => void editMorning(row, 'route_id', v), 'Reggeli járat')}
                </div>
                {(showTrainee || trainee) && (n || m) && (
                  <div className="dp-line">
                    <label title="Betanuló"><Icon name="user" size={14} /><span className="dp-lbl">Betanuló</span></label>
                    {picker(trainee, 'Betanuló', b, (id) => void editTrainee(row, id), n ? 'night' : 'day')}
                    <span />
                  </div>
                )}
                {/* az üres sor levehető: a kézzel hozzáadott és a ki nem osztott járaté is (pl. aznap nem megy) */}
                {!row.carId && (
                  <div className="dp-foot" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="link-btn tiny" title="Üres sor levétele a listáról"
                      onClick={() => (row.slotRoute ? setHiddenSlots((p) => [...p, row.slotRoute!]) : setExtraRows((x) => Math.max(0, x - 1)))}>sor levétele</button>
                  </div>
                )}
                {row.carId && (
                  <div className="dp-foot">
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <Icon name="truck" size={13} />
                      <select className="select dp-car" value={row.carId} disabled={b} title="Autó" aria-label="Autó" onChange={(e) => void changeCar(row, e.target.value)}>
                        {freeBoxCars(row).map((id) => <option key={id} value={id}>{plateOf(id)}</option>)}
                        {!boxCarIds.includes(row.carId) && <option value={row.carId}>{plateOf(row.carId)}</option>}
                      </select>
                    </span>
                    <ConfirmButton className="link-btn tiny" confirmLabel="Biztos? Sor törlése" disabled={b} onConfirm={() => void removeRow(row)}>sor törlése</ConfirmButton>
                  </div>
                )}
              </div>
            </div>
          )
        })}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn ghost sm auto" onClick={() => setExtraRows((x) => x + 1)}><Icon name="plus" size={14} />Még egy sor (pl. csak reggeli kör)</button>
          {!anyTrainee && <button type="button" className="btn ghost sm auto" onClick={() => setTraineeMode((v) => !v)}><Icon name="user" size={14} />{traineeMode ? 'Betanuló mezők elrejtése' : 'Betanuló mezők'}</button>}
        </div>
      </div>

      {/* ---- Üzenet a csoportba ---- */}
      <div className="dp-sec">
        <div className="dp-head"><Icon name="send" size={16} />Üzenet a csoportba</div>
        {message ? (
          <>
            <textarea className="input dp-msg" readOnly value={message} rows={Math.min(18, message.split('\n').length + 1)} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn" onClick={() => void copyMessage()}><Icon name="clipboard" />Másolás üzenetként</button>
            <div className="tiny muted">A szöveg a fenti beosztásból készül. A felvétel helyét és idejét (pl. Tököl 23 óra) beillesztés után írd hozzá.</div>
          </>
        ) : <div className="tiny muted">Amint van beosztás erre a napra, itt megjelenik a csoportba másolható szöveg.</div>}
      </div>
    </div>
  )
}
