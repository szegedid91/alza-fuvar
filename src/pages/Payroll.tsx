import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { useAuth } from '../context/AuthContext'
import { monthRange, currentYm, buildDayComps, payForDay, payrollDays, xlPayOf, boxPayOf, accountingView, type PayrollRow, type PayRole, type AdvanceBasis } from '../lib/payroll'
import { monthCloseChecks, type CloseGroup } from '../lib/monthClose'
import type { PlanShift } from '../lib/dayPlan'
import { readPayBasis, savePayBasis } from '../lib/payBasis'
import { formatHuf, isCrewRole, formatDate, formatDateTime, parseHuf, todayISO } from '../lib/labels'
import { exportRowsToXlsx } from '../lib/export'
import { openPayslip } from '../lib/payslip'
import ConfirmButton from '../components/ConfirmButton'
import Icon from '../components/Icon'
import Skeleton from '../components/Skeleton'
import { shiftMonth, monthTitle } from '../lib/calendar'
import { normalize } from '../lib/boxSheet'
import type { Tables } from '../lib/database.types'
import { errMsg } from '../lib/errors'
import XlResultsCard from '../components/XlResultsCard'

interface WorkspaceRate { id: string; name: string; driver: number; loader: number; trainee: number; box: number; boxTrainee: number; box2: number; xlBonusOver: number; xlBonus: number }

// Havi zárás: zárolt hónapra a DB-trigger tiltja a bér-befolyásoló írásokat
// (előleg/levonás, beosztás, becsekkolás, tankolás). Csak admin zárolhat/oldhat.
// Nem külön kártya: a hónap összesítő kártyájának alján, munkaterületenként egy sor.
function MonthLockRows({ ym, workspaces, checks }: { ym: string; workspaces: WorkspaceRate[]; checks: Record<string, CloseGroup[]> }) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)

  const { data: locks } = useQuery({
    queryKey: ['payroll-locks', ym],
    queryFn: async () => {
      const { data, error } = await supabase.from('payroll_locks').select('*').eq('ym', ym)
      if (error) throw error // hibánál ne mutassunk minden hónapot "nyitottnak"
      return data ?? []
    },
  })

  const toggle = useMutation({
    mutationFn: async ({ wsId, locked }: { wsId: string; locked: boolean }) => {
      if (locked) {
        const { error } = await supabase.from('payroll_locks').delete().eq('workspace_id', wsId).eq('ym', ym)
        if (error) throw error
      } else {
        const { error } = await supabase.from('payroll_locks').insert({ workspace_id: wsId, ym, locked_by: profile!.id })
        if (error) throw error
      }
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ['payroll-locks'] }) },
    onError: (e) => setError(errMsg(e, 'Hiba')),
  })

  return (
    <div className="stack" style={{ gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      {error && <div className="alert error">{error}</div>}
      {workspaces.map((w) => {
        const lock = (locks ?? []).find((l) => l.workspace_id === w.id)
        const groups = checks[w.id] ?? []
        return (
          <div key={w.id} className="stack" style={{ gap: 8 }}>
          {/* Zárás előtti ellenőrzőlista — zárolt hónapnál már nincs mit nézni */}
          {!lock && (groups.length === 0 ? (
            <div className="alert success row" style={{ gap: 6 }}><Icon name="check-circle" size={16} />Zárás előtti ellenőrzés{workspaces.length > 1 ? ` — ${w.name}` : ''}: minden rendben, a hónap zárható.</div>
          ) : (
            <div className="alert warn stack" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 6 }}><Icon name="alert-triangle" size={16} />Zárás előtt nézd meg{workspaces.length > 1 ? ` — ${w.name}` : ''}:</div>
              {groups.map((g) => (
                <div key={g.title}>
                  <div className="small" style={{ fontWeight: 700 }}>{g.title}</div>
                  {g.lines.slice(0, 8).map((l, i) => <div key={i} className="tiny" style={{ fontWeight: 500 }}>{l}</div>)}
                  {g.lines.length > 8 && <div className="tiny muted">és még {g.lines.length - 8}…</div>}
                </div>
              ))}
            </div>
          ))}
          <div className="between" style={{ gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div className="small row" style={{ gap: 6, fontWeight: 700 }}>
                <Icon name={lock ? 'lock' : 'unlock'} size={14} style={{ color: lock ? 'var(--warning)' : 'var(--text-dim)' }} />
                Havi zárás{workspaces.length > 1 ? ` — ${w.name}` : ''}
              </div>
              <div className="tiny muted">{lock ? `Zárolva: ${formatDateTime(lock.locked_at)}` : 'Zárolás után a hónap bére nem változhat (előleg, levonás, beosztás, becsekkolás, tankolás).'}</div>
            </div>
            {/* Két koppintás: a zárolás az összes vezető szerkesztését tiltja, a feloldás a bért teszi módosíthatóvá */}
            <ConfirmButton
              className={`btn sm ${lock ? 'danger-outline' : 'secondary'}`}
              confirmLabel={lock ? 'Biztos? Feloldás' : 'Biztos? Zárolás'}
              disabled={toggle.isPending}
              onConfirm={() => toggle.mutate({ wsId: w.id, locked: !!lock })}
            >
              {lock ? <><Icon name="unlock" />Feloldás</> : <><Icon name="lock" />Hónap zárolása</>}
            </ConfirmButton>
          </div>
          </div>
        )
      })}
    </div>
  )
}

export default function Payroll() {
  const [ym, setYm] = useState(currentYm())
  // A napok alapja: a becsekkolások vagy a beosztás (a mai napig — a jövőbeli beosztott napok
  // csak tervként látszanak). A választás közös az Előleg / levonás oldallal.
  const [basis, setBasis] = useState<AdvanceBasis>(() => readPayBasis())
  const changeBasis = (b: AdvanceBasis) => { setBasis(b); savePayBasis(b) }
  const today = todayISO()
  const range = useMemo(() => monthRange(ym), [ym])

  const { data, isLoading, isError, error: loadError } = useQuery({
    queryKey: ['payroll', ym, basis, today, 'v9'],
    queryFn: async () => {
      // admin minden tenantot lát; a hónap-szintű lekérdezések lapozva jönnek
      // (1000 sor felett is teljesek), és minden hiba dob — csonka adatból nem számolunk bért
      const [profilesRes, workspacesRes, rateHistRes, rawCheckins, rawShifts, adj, xlResults] = await Promise.all([
        // Státusz-szűrő NÉLKÜL: a hónap közben letiltott munkatársnak is jár a
        // ledolgozott napjaiért a bér — csak a bér nélküli inaktívakat hagyjuk ki lent
        supabase.from('profiles').select('*, workspace:workspaces!profiles_workspace_id_fkey(name)'),
        supabase.from('workspaces').select('id, name, driver_day_rate, loader_day_rate, trainee_day_rate, box_day_rate, box_trainee_day_rate, box_round2_day_rate, xl_bonus_over, xl_bonus_amount').order('name'),
        // A hónapra ÉRVÉNYES napidíjak: minden olyan sor, ami a hónap kezdetéig
        // hatályba lépett — munkaterületenként a legutolsó számít
        supabase.from('workspace_rate_history')
          .select('workspace_id, valid_from, driver_day_rate, loader_day_rate, trainee_day_rate, box_day_rate, box_trainee_day_rate, box_round2_day_rate, xl_bonus_over, xl_bonus_amount')
          .lte('valid_from', range.start).order('valid_from'),
        // A hónap UTÁNI nap is kell (lte): annak az éjszakai köre a hónap utolsó estéjén indul, tehát ide számít
        fetchAll((f, t) => supabase.from('check_ins').select('user_id, work_date, workspace_id')
          .gte('work_date', range.start).lte('work_date', range.endExclusive).order('id').range(f, t)),
        fetchAll((f, t) => supabase.from('shifts').select('driver_id, loader_id, trainee_id, work_date, workspace_id, round, is_box, car_id, route_id, car:cars(plate, category:car_categories(box_sheet))')
          .gte('work_date', range.start).lte('work_date', range.endExclusive).order('id').range(f, t)),
        fetchAll((f, t) => supabase.from('adjustments').select('user_id, type, amount, work_date, paid_on, reason')
          .gte('work_date', range.start).lt('work_date', range.endExclusive).order('id').range(f, t)),
        // XL sikerdíj: az autók napi sikeres címszámai
        fetchAll((f, t) => supabase.from('xl_day_results').select('car_id, work_date, success_count')
          .gte('work_date', range.start).lt('work_date', range.endExclusive).order('id').range(f, t)),
      ])
      if (profilesRes.error) throw profilesRes.error
      if (workspacesRes.error) throw workspacesRes.error
      // ELSZÁMOLÁSI NÉZET: minden kör a saját naptári napján (a Box éjszakai köre az indulás estéjén) —
      // hónapfordulón az esti indulású kör még ehhez a hónaphoz, a másnap reggeli már a következőhöz tartozik
      const { shifts, checkins } = accountingView(rawShifts ?? [], rawCheckins ?? [], range)
      const profiles = profilesRes.data
      const workspaces = workspacesRes.data

      // Napidíjak munkaterületenként — a KIVÁLASZTOTT HÓNAPRA érvényes érték.
      // Egy későbbi emelés így nem írja át visszamenőleg a korábbi hónapokat.
      if (rateHistRes.error) throw rateHistRes.error
      const rates: Record<string, WorkspaceRate> = {}
      for (const w of workspaces ?? []) {
        rates[w.id] = { id: w.id, name: w.name, driver: Number(w.driver_day_rate ?? 0), loader: Number(w.loader_day_rate ?? 0), trainee: Number(w.trainee_day_rate ?? 0), box: Number(w.box_day_rate ?? 0), boxTrainee: Number(w.box_trainee_day_rate ?? 0), box2: Number(w.box_round2_day_rate ?? 0), xlBonusOver: Number(w.xl_bonus_over ?? 0), xlBonus: Number(w.xl_bonus_amount ?? 0) }
      }
      // valid_from szerint növekvő sorrendben jön: az utolsó illeszkedő nyer
      for (const r of rateHistRes.data ?? []) {
        const ws = rates[r.workspace_id]
        if (ws) { ws.driver = Number(r.driver_day_rate ?? 0); ws.loader = Number(r.loader_day_rate ?? 0); ws.trainee = Number(r.trainee_day_rate ?? 0); ws.box = Number(r.box_day_rate ?? 0); ws.boxTrainee = Number(r.box_trainee_day_rate ?? 0); ws.box2 = Number(r.box_round2_day_rate ?? 0); ws.xlBonusOver = Number(r.xl_bonus_over ?? 0); ws.xlBonus = Number(r.xl_bonus_amount ?? 0) }
      }

      // Napi összetevők a beosztásból (kulcs `${userId}|${date}`) — közös segéd a lib/payroll-ban
      const compByUserDay = buildDayComps(shifts ?? [], xlResults ?? [])

      // Fizetendő napok usereként (duplázás nélkül): a becsekkolásból, vagy „beosztás alapján”
      // módban a beosztásból a mai napig; a hátralévő beosztott napok külön, tervként
      const { paid: daysByUser, future: futureByUser } = payrollDays(basis, checkins ?? [], shifts ?? [], today)
      const plannedPeople = new Set((shifts ?? []).flatMap((s) => [s.driver_id, s.loader_id, s.trainee_id]).filter((x): x is string => !!x))
      const checkinCount = (checkins ?? []).length

      // Előleg/levonás tételesen is (dátum + indok) — a bérlap napi bontásához
      const advByUser = new Map<string, number>()
      const dedByUser = new Map<string, number>()
      const advItemsByUser = new Map<string, { date: string; amount: number; reason: string | null }[]>()
      const dedItemsByUser = new Map<string, { date: string; amount: number; reason: string | null }[]>()
      for (const a of adj ?? []) {
        const map = a.type === 'advance' ? advByUser : dedByUser
        map.set(a.user_id, (map.get(a.user_id) ?? 0) + Number(a.amount))
        const items = a.type === 'advance' ? advItemsByUser : dedItemsByUser
        if (!items.has(a.user_id)) items.set(a.user_id, [])
        // az előlegnél a kifizetés napja látszik (ha külön meg van adva)
        items.get(a.user_id)!.push({ date: a.type === 'advance' ? a.paid_on ?? a.work_date : a.work_date, amount: Number(a.amount), reason: a.reason ?? null })
      }
      const rows: PayrollRow[] = ((profiles ?? []) as unknown as (Tables<'profiles'> & { workspace: { name: string } | null })[])
        // A hónap TÉNYEI döntenek, nem a mai szerep: akinek van fizetett / tervezett napja vagy előlege, levonása,
        // az szerepel akkor is, ha azóta vezető lett vagy le lett tiltva. Nulla soros csak az aktív munkatárs.
        .filter((p) => (daysByUser.get(p.id)?.size ?? 0) > 0 || (futureByUser.get(p.id)?.size ?? 0) > 0 || (advByUser.get(p.id) ?? 0) !== 0 || (dedByUser.get(p.id) ?? 0) !== 0 || (isCrewRole(p.role) && p.status === 'active'))
        .map((p) => {
          const dayMap = daysByUser.get(p.id) ?? new Map<string, string>()
          let driverDays = 0
          let loaderDays = 0
          let traineeDays = 0
          let boxDays = 0
          let boxTraineeDays = 0
          let boxRound2Days = 0
          let base = 0
          const workedDays: { date: string; role: PayRole; rate: number; rounds?: number; label?: string }[] = []
          let driverPay = 0
          let loaderPay = 0
          let traineePay = 0
          let boxPay = 0
          let boxTraineePay = 0
          let boxRound2Pay = 0
          let xlBonusDays = 0
          let xlBonusPay = 0
          for (const [date, wsId] of dayMap) {
            const r = rates[wsId ?? p.workspace_id ?? '']
            const d = payForDay(compByUserDay.get(`${p.id}|${date}`), r)
            if (d.driver != null) { driverDays++; driverPay += d.driver }
            if (d.loader != null) { loaderDays++; loaderPay += d.loader }
            if (d.box != null) { boxDays += d.boxUnits; boxPay += d.box }
            if (d.box2 != null) { boxRound2Days += d.box2Units; boxRound2Pay += d.box2 }
            if (d.trainee != null) { traineeDays++; traineePay += d.trainee }
            if (d.boxTrainee != null) { boxTraineeDays += d.boxTraineeUnits; boxTraineePay += d.boxTrainee }
            if (d.xlBonus != null) { xlBonusDays++; xlBonusPay += d.xlBonus }
            base += d.rate
            workedDays.push({ date, role: d.role, rate: d.rate, rounds: d.rounds, label: d.label })
          }
          workedDays.sort((a, b) => a.date.localeCompare(b.date))
          let futurePay = 0
          const futureMap = futureByUser.get(p.id)
          for (const [date, wsId] of futureMap ?? []) futurePay += payForDay(compByUserDay.get(`${p.id}|${date}`), rates[wsId ?? p.workspace_id ?? '']).rate
          const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date)
          const wsRate = rates[p.workspace_id ?? '']
          const advances = advByUser.get(p.id) ?? 0
          const deductions = dedByUser.get(p.id) ?? 0
          return {
            userId: p.id, name: p.full_name || p.email || '—', workspace: p.workspace?.name ?? '—',
            workspaceId: p.workspace_id, driverDays, loaderDays, traineeDays, boxDays, boxTraineeDays, boxRound2Days, days: dayMap.size,
            driverRate: wsRate?.driver ?? 0, loaderRate: wsRate?.loader ?? 0, traineeRate: wsRate?.trainee ?? 0, boxRate: wsRate?.box ?? 0, boxTraineeRate: wsRate?.boxTrainee ?? 0, boxRound2Rate: wsRate?.box2 ?? 0,
            driverPay, loaderPay, traineePay, boxPay, boxTraineePay, boxRound2Pay, xlBonusDays, xlBonusPay,
            advances, deductions, base,
            futureDays: futureMap?.size ?? 0, futurePay,
            status: p.status as string,
            earned: base - deductions,
            total: base - advances - deductions,
            workedDays,
            advanceItems: (advItemsByUser.get(p.id) ?? []).sort(byDate),
            deductionItems: (dedItemsByUser.get(p.id) ?? []).sort(byDate),
          }
        })
        .sort((a, b) => a.workspace.localeCompare(b.workspace) || a.name.localeCompare(b.name))

      const wsList: WorkspaceRate[] = Object.values(rates).sort((a, b) => a.name.localeCompare(b.name))
      // A hónapzárás ellenőrzőlistájához: a nyers beosztás (járattal), a nevek és a rendszámok
      const names: Record<string, string> = {}
      for (const p of (profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]) names[p.id] = p.full_name || p.email || '—'
      const plates: Record<string, string> = {}
      const closeShifts = (rawShifts ?? []).map((x) => {
        const car = x.car as unknown as { plate: string; category: { box_sheet: boolean } | null } | null
        if (x.car_id && car?.plate) plates[x.car_id] = car.plate
        return { car_id: x.car_id, work_date: x.work_date, round: x.round, driver_id: x.driver_id, loader_id: x.loader_id, trainee_id: x.trainee_id, route_id: x.route_id, is_box: x.is_box ?? !!car?.category?.box_sheet, workspace_id: x.workspace_id } as PlanShift & { workspace_id: string }
      })
      return { rows, workspaces: wsList, plannedCount: plannedPeople.size, checkinCount, closeShifts, names, plates }
    },
  })

  async function exportXlsx() {
    if (!data) return
    await exportRowsToXlsx(`ber_${ym}.xlsx`, `Bér ${ym}`, data.rows.map((r) => ({
      'Munkatárs': r.name, 'Munkaterület': r.workspace, 'Alap': basis === 'schedule' ? 'beosztás' : 'becsekkolás',
      'XL sofőr nap': r.driverDays, 'XL rakodó nap': r.loaderDays, 'Box kör (alapdíj)': r.boxDays, 'Box második kör': r.boxRound2Days, 'XL sikerdíjas nap': r.xlBonusDays ?? 0, 'XL betanuló nap': r.traineeDays, 'Box betanuló nap': r.boxTraineeDays, [basis === 'schedule' ? 'Beosztott nap' : 'Ledolgozott nap']: r.days,
      'XL sofőr napidíj': r.driverRate, 'XL rakodó napidíj': r.loaderRate, 'Box kör díja': r.boxRate, 'Box második kör díja': r.boxRound2Rate, 'XL betanuló napidíj': r.traineeRate, 'Box betanuló napidíj': r.boxTraineeRate, 'XL sikerdíj': r.xlBonusPay ?? 0, 'Alapbér': r.base,
      'AlzaBox bér': boxPayOf(r), 'XL bér': xlPayOf(r),
      'Előleg': r.advances, 'Levonás': r.deductions, 'Fizetés': r.total,
    })))
  }

  // Alapból csak azok, akiknél van mit elszámolni (nap, előleg vagy levonás) —
  // 20+ nullás sor elrejtené a lényeget. Az export mindig az összes sort viszi.
  const [onlyWorked, setOnlyWorked] = useState(true)
  // Gyors keresés névre (ékezet- és kisbetű-független) — kereséskor az „Elszámolás / Mind” szűrő nem számít
  const [q, setQ] = useState('')
  const relevant = (r: PayrollRow) => r.days > 0 || r.advances > 0 || r.deductions > 0 || (r.futureDays ?? 0) > 0
  const words = normalize(q).split(/\s+/).filter(Boolean)
  const matches = (r: PayrollRow) => words.every((w) => normalize(r.name).includes(w) || normalize(r.workspace).includes(w))
  // Hónapzárás előtti ellenőrzőlista munkaterületenként (járat nélküli kör, duplán beosztott ember, túl sok előleg)
  const closeChecks = useMemo(() => {
    const out: Record<string, CloseGroup[]> = {}
    if (!data) return out
    for (const w of data.workspaces) {
      out[w.id] = monthCloseChecks({
        ym, today, shifts: data.closeShifts.filter((x) => x.workspace_id === w.id),
        nameOf: (id) => data.names[id] ?? 'Ismeretlen', plateOf: (id) => data.plates[id] ?? '?',
        rows: data.rows.filter((r) => r.workspaceId === w.id), fmt: formatHuf, basisLabel: basis === 'schedule' ? 'beosztás' : 'becsekkolás',
      })
    }
    return out
  }, [data, ym, today, basis])
  const shownRows = (data?.rows ?? []).filter((r) => (words.length ? matches(r) : !onlyWorked || relevant(r)))
  const workedCount = (data?.rows ?? []).filter(relevant).length
  const totals = (data?.rows ?? []).reduce(
    (a, r) => ({ pay: a.pay + r.total, days: a.days + r.days, deductions: a.deductions + r.deductions, advances: a.advances + r.advances, futureDays: a.futureDays + (r.futureDays ?? 0), futurePay: a.futurePay + (r.futurePay ?? 0), xl: a.xl + xlPayOf(r), box: a.box + boxPayOf(r) }),
    { pay: 0, days: 0, deductions: 0, advances: 0, futureDays: 0, futurePay: 0, xl: 0, box: 0 },
  )

  return (
    <div className="stack">
      <h2>Bér / kimutatás</h2>
      <div className="card stack primary">
        {/* Hónap-léptető magyar hónapnévvel (a natív month-mező a böngésző nyelvén írna) */}
        <div className="between">
          <button className="icon-btn" aria-label="Előző hónap" onClick={() => setYm(shiftMonth(ym, -1))}><Icon name="chevron-left" /></button>
          <div className="card-title" style={{ margin: 0 }}><Icon name="calculator" />{monthTitle(ym)}</div>
          <button className="icon-btn" aria-label="Következő hónap" onClick={() => setYm(shiftMonth(ym, 1))}><Icon name="chevron-right" /></button>
        </div>
        {/* Napok alapja: becsekkolás vagy beosztás — mindkettő elszámolási alap */}
        <div className="tabs compact" style={{ marginBottom: 0 }}>
          <button className={basis === 'checkin' ? 'active' : ''} onClick={() => changeBasis('checkin')}><Icon name="qr-code" size={16} />Becsekkolás alapján</button>
          <button className={basis === 'schedule' ? 'active' : ''} onClick={() => changeBasis('schedule')}><Icon name="calendar" size={16} />Beosztás alapján</button>
        </div>
        {data && basis === 'checkin' && data.checkinCount === 0 && data.plannedCount > 0 && (
          <div className="alert info row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <Icon name="info" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>Ebben a hónapban még nincs becsekkolás, de {data.plannedCount} munkatárs be van osztva — a beosztás szerinti bérhez válts „Beosztás alapján” nézetre.</span>
          </div>
        )}
        {data && basis === 'schedule' && (
          <div className="tiny muted">
            A bér a beosztás napjaiból számol{ym === today.slice(0, 7) ? ', a mai napig' : ''} — becsekkolás nélkül is. A bérlap és az export is ezt mutatja; az Előleg / levonás oldal ugyanezt az alapot használja.
            {totals.futureDays > 0 && <> A hónapból még <strong>{totals.futureDays}</strong> beosztott nap van hátra (<strong>{formatHuf(totals.futurePay)}</strong>) — ezzel együtt a tervezett havi bér <strong>{formatHuf(totals.pay + totals.futurePay)}</strong>.</>}
          </div>
        )}
        {data && (
          <div className="grid-2">
            <div><div className="tiny muted">Kifizetendő összesen</div><div className="num num-lg">{formatHuf(totals.pay)}</div></div>
            <div><div className="tiny muted">{basis === 'schedule' ? 'Beosztott napok' : 'Ledolgozott napok'}</div><div className="num num-lg">{totals.days}</div></div>
            {/* alapbér megbízó szerint: az AlzaBox-os napok és az XL-es napok díja külön */}
            <div><div className="tiny muted">AlzaBox bér (alap)</div><div className="num">{formatHuf(totals.box)}</div></div>
            <div><div className="tiny muted">XL bér (alap)</div><div className="num">{formatHuf(totals.xl)}</div></div>
            <div><div className="tiny muted">Levonás</div><div className="num" style={{ color: totals.deductions > 0 ? 'var(--danger)' : undefined }}>{formatHuf(totals.deductions)}</div></div>
            <div><div className="tiny muted">Felvett előleg</div><div className="num">{formatHuf(totals.advances)}</div></div>
          </div>
        )}
        <div className="btn-grid">
          <button className="btn ghost sm" disabled={ym === currentYm()} onClick={() => setYm(currentYm())}>Ez a hónap</button>
          <button className="btn secondary sm" disabled={!data || data.rows.length === 0} onClick={() => void exportXlsx()}><Icon name="file-text" />Exportálás Excelbe</button>
        </div>
        {data && <MonthLockRows ym={ym} workspaces={data.workspaces} checks={closeChecks} />}
      </div>

      {isLoading && <><Skeleton rows={3} /><Skeleton rows={4} /></>}
      {isError && (
        <div className="alert error">
          A béradatok betöltése nem sikerült{loadError ? `: ${errMsg(loadError, 'ismeretlen hiba')}` : ''}. Frissítsd az oldalt.
        </div>
      )}

      {data && data.workspaces.map((w) => (
        <RateHistoryCard key={w.id} ws={w} currentYm={ym} />
      ))}

      {data && <XlResultsCard ym={ym} rates={data.workspaces} />}

      {!isLoading && (data?.rows.length ?? 0) === 0 && <div className="empty"><span className="ico"><Icon name="calculator" size={40} /></span>Nincs adat a munkatársakról.</div>}

      {data && data.rows.length > 0 && (
        <div className="between">
          <div className="card-title" style={{ margin: 0 }}><Icon name="users" />Munkatársak</div>
          <div className="row" style={{ gap: 6 }}>
            {([[true, `Elszámolás · ${workedCount}`], [false, `Mind · ${data.rows.length}`]] as const).map(([v, label]) => (
              <button key={String(v)} type="button" className={`badge ${onlyWorked === v ? 'primary' : ''}`}
                style={{ cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700, minHeight: 32 }}
                onClick={() => setOnlyWorked(v)}>{label}</button>
            ))}
          </div>
        </div>
      )}
      {data && data.rows.length > 0 && (
        <div className="input-icon">
          <Icon name="search" />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Keresés névre (pl. Nagy Gábor)" autoComplete="off" />
        </div>
      )}
      {data && data.rows.length > 0 && shownRows.length === 0 && (
        <div className="empty"><span className="ico"><Icon name="calculator" size={40} /></span>{words.length ? `Nincs ilyen nevű munkatárs: „${q.trim()}”` : 'Ebben a hónapban még nincs elszámolandó tétel.'}</div>
      )}

      {shownRows.map((r) => <PayrollCard key={r.userId} row={r} ym={ym} basis={basis} />)}
    </div>
  )
}

// Napidíj-történet egy munkaterülethez: melyik hónaptól mennyi volt a díj,
// és hónapról hónapra hány százalék volt a változás. Új sor felvételekor a
// bérszámítás AZ ADOTT HÓNAPTÓL automatikusan az új díjjal számol.
// Hónapnevek "-tól/-től" toldalékkal (magyar hangrend szerint, kézzel)
const MONTH_FROM = ['januártól', 'februártól', 'márciustól', 'áprilistól', 'májustól', 'júniustól',
  'júliustól', 'augusztustól', 'szeptembertől', 'októbertől', 'novembertől', 'decembertől']

function pct(from: number, to: number): string | null {
  if (!Number.isFinite(from) || from <= 0 || from === to) return null
  const p = ((to - from) / from) * 100
  const sign = p > 0 ? '+' : ''
  return `${sign}${Math.abs(p) >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`
}

function RateHistoryCard({ ws, currentYm: nowYm }: { ws: WorkspaceRate; currentYm: string }) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const isAdmin = profile?.role === 'admin'
  const [open, setOpen] = useState(false)
  // a kártya alapból össze van csukva: a díjak ritkán változnak, a bér-oldalon a munkatársak a lényeg
  const [expanded, setExpanded] = useState(false)
  const [addFrom, setAddFrom] = useState(nowYm)
  const [driver, setDriver] = useState('')
  const [loader, setLoader] = useState('')
  const [trainee, setTrainee] = useState('')
  const [box, setBox] = useState('')
  const [boxTrainee, setBoxTrainee] = useState('')
  const [box2, setBox2] = useState('')
  // XL sikerdíj: ennyi sikeres cím FELETT jár, és mennyi (Ft / nap / fő)
  const [bonusOver, setBonusOver] = useState('')
  const [bonus, setBonus] = useState('')
  // Kezdeti díj: minden hónapra érvényes, amíg nincs későbbi díj (valid_from = 2000-01-01)
  const [asBase, setAsBase] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: history } = useQuery({
    queryKey: ['rate-history', ws.id, 'v4'],
    queryFn: async () => {
      const { data, error } = await supabase.from('workspace_rate_history')
        .select('id, valid_from, driver_day_rate, loader_day_rate, trainee_day_rate, box_day_rate, box_trainee_day_rate, box_round2_day_rate, xl_bonus_over, xl_bonus_amount')
        .eq('workspace_id', ws.id)
        .order('valid_from', { ascending: false })
      if (error) throw error
      return data ?? []
    },
  })

  const save = useMutation({
    mutationFn: async () => {
      // forint: „25.000” = 25 000 Ft
      const d = parseHuf(driver)
      const l = parseHuf(loader)
      const tr = trainee.trim() ? parseHuf(trainee) : 0
      const bx = box.trim() ? parseHuf(box) : 0
      const bt = boxTrainee.trim() ? parseHuf(boxTrainee) : 0
      const b2 = box2.trim() ? parseHuf(box2) : 0
      const bo = bonusOver.trim() ? Number(bonusOver.trim()) : 0
      const ba = bonus.trim() ? parseHuf(bonus) : 0
      if (!Number.isFinite(d) || !Number.isFinite(l) || !Number.isFinite(tr) || !Number.isFinite(bx) || !Number.isFinite(bt) || !Number.isFinite(b2) || d < 0 || l < 0 || tr < 0 || bx < 0 || bt < 0 || b2 < 0) {
        throw new Error('Érvénytelen összeg — írj be számot, pl. 25 000')
      }
      if (!Number.isInteger(bo) || bo < 0 || bo > 999 || !Number.isFinite(ba) || ba < 0) throw new Error('A sikerdíj küszöbe egész szám (pl. 40), az összege forint (pl. 3 000).')
      if (ba > 0 && bo === 0) throw new Error('Add meg, hány sikeres cím felett jár a sikerdíj.')
      // LOG-23: üres hónap-mező „-01”-ként ment volna a szervernek
      if (!asBase && !/^\d{4}-\d{2}$/.test(addFrom)) throw new Error('Add meg a hónapot, amelytől a díj érvényes.')
      const { error } = await supabase.rpc('set_workspace_rate_from', {
        p_workspace_id: ws.id, p_valid_from: asBase ? '2000-01-01' : `${addFrom}-01`, p_driver_rate: d, p_loader_rate: l, p_trainee_rate: tr, p_box_rate: bx, p_box_trainee_rate: bt, p_box_round2_rate: b2,
        p_xl_bonus_over: bo, p_xl_bonus_amount: ba,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setError(null); setDriver(''); setLoader(''); setTrainee(''); setBox(''); setBoxTrainee(''); setBox2(''); setBonusOver(''); setBonus(''); setAsBase(false); setOpen(false)
      void qc.invalidateQueries({ queryKey: ['rate-history', ws.id] })
      void qc.invalidateQueries({ queryKey: ['payroll'] })
    },
    onError: (e) => setError(errMsg(e, 'A mentés nem sikerült')),
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('delete_workspace_rate', { p_id: id })
      if (error) throw error
    },
    onSuccess: () => {
      setError(null)
      void qc.invalidateQueries({ queryKey: ['rate-history', ws.id] })
      void qc.invalidateQueries({ queryKey: ['payroll'] })
    },
    onError: (e) => setError(errMsg(e, 'A törlés nem sikerült')),
  })

  // Évekre bontva, azon belül hónapok — a változás az ELŐZŐ (régebbi) sorhoz képest
  const rows = history ?? []
  const byYear = new Map<string, typeof rows>()
  for (const r of rows) {
    if (r.valid_from === '2000-01-01') continue // a kiinduló sor külön látszik
    const y = r.valid_from.slice(0, 4)
    byYear.set(y, [...(byYear.get(y) ?? []), r])
  }
  const base = rows.find((r) => r.valid_from === '2000-01-01')
  const prevOf = (idx: number) => rows[idx + 1] // a lista csökkenő sorrendű
  const today = `${nowYm}-01`
  const activeRow = rows.find((r) => r.valid_from <= today) ?? null

  return (
    <div className="card stack" style={{ borderColor: 'var(--primary)' }}>
      <button type="button" className="between" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}
        style={{ width: '100%', background: 'transparent', border: 'none', padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
        <div className="card-title" style={{ margin: 0 }}><Icon name="banknote" />Napidíjak — {ws.name}</div>
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} style={{ color: 'var(--text-dim)' }} />
      </button>
      {expanded && <>
      <div className="between">
        <div className="tiny muted">Érvényes: {monthTitle(nowYm)}</div>
        {isAdmin && (
          <button className="btn ghost sm" onClick={() => {
            if (!open) {
              // a most érvényes díjakkal indul: elég azt az egy mezőt átírni, ami változik
              const v = (n: number) => (n > 0 ? String(n) : '')
              setDriver(String(ws.driver)); setLoader(String(ws.loader)); setBox(v(ws.box)); setBox2(v(ws.box2)); setTrainee(v(ws.trainee)); setBoxTrainee(v(ws.boxTrainee))
              setBonusOver(v(ws.xlBonusOver)); setBonus(v(ws.xlBonus)); setAsBase(false)
            }
            setOpen((o) => !o); setError(null)
          }}>
            {open ? 'Bezárás' : <><Icon name="plus" />Emelés hónaptól</>}
          </button>
        )}
      </div>

      <div className="small" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '4px 16px' }}>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="truck" size={14} />XL sofőr/nap</span><span className="num">{formatHuf(ws.driver)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="package" size={14} />XL rakodó/nap</span><span className="num">{formatHuf(ws.loader)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="car" size={14} />Box kör díja</span><span className="num">{formatHuf(ws.box)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="repeat" size={14} />Box második kör</span><span className="num">{formatHuf(ws.box2)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="user" size={14} />XL betanuló/nap</span><span className="num">{formatHuf(ws.trainee)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="user" size={14} />Box betanuló/nap</span><span className="num">{formatHuf(ws.boxTrainee)}</span></div>
        <div className="between"><span className="muted row" style={{ gap: 4, whiteSpace: 'nowrap' }}><Icon name="trending-up" size={14} />XL sikerdíj</span><span className="num">{ws.xlBonus > 0 ? `${ws.xlBonusOver} cím felett +${formatHuf(ws.xlBonus)}` : 'nincs'}</span></div>
      </div>
      {open && isAdmin && (
        <div className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <label className="row" style={{ gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={asBase} onChange={(e) => setAsBase(e.target.checked)} style={{ width: 20, height: 20 }} />
            <span className="small">Kezdeti (alap) díj — ezzel indul minden, amíg egy későbbi hónaptól nem emelsz</span>
          </label>
          {!asBase && (
            <div className="field">
              <label>Ettől a hónaptól érvényes</label>
              <input className="input" type="month" value={addFrom} onChange={(e) => setAddFrom(e.target.value)} />
            </div>
          )}
          <div className="grid-2">
            <div className="field">
              <label>XL sofőr napidíj (Ft)</label>
              <input className="input" inputMode="decimal" value={driver} onFocus={(e) => e.target.select()} onChange={(e) => setDriver(e.target.value)} placeholder="pl. 25 000" />
            </div>
            <div className="field">
              <label>XL rakodó napidíj (Ft)</label>
              <input className="input" inputMode="decimal" value={loader} onFocus={(e) => e.target.select()} onChange={(e) => setLoader(e.target.value)} placeholder="pl. 20 000" />
            </div>
            <div className="field">
              <label>Box kör díja (Ft) — egy éjszakai vagy egy reggeli körért</label>
              <input className="input" inputMode="decimal" value={box} onFocus={(e) => e.target.select()} onChange={(e) => setBox(e.target.value)} placeholder="pl. 22 000" />
            </div>
            <div className="field">
              <label>Box második kör díja (Ft) — ha az éjszakai után a reggelit is ő viszi, a reggeliért ez jár</label>
              <input className="input" inputMode="decimal" value={box2} onFocus={(e) => e.target.select()} onChange={(e) => setBox2(e.target.value)} placeholder="pl. 10 000" />
            </div>
            <div className="field">
              <label>XL betanuló napidíj (Ft)</label>
              <input className="input" inputMode="decimal" value={trainee} onFocus={(e) => e.target.select()} onChange={(e) => setTrainee(e.target.value)} placeholder="0 = nem fizetett" />
            </div>
            <div className="field">
              <label>Box betanuló napidíj (Ft)</label>
              <input className="input" inputMode="decimal" value={boxTrainee} onFocus={(e) => e.target.select()} onChange={(e) => setBoxTrainee(e.target.value)} placeholder="0 = nem fizetett" />
            </div>
            <div className="field">
              <label>XL sikerdíj — ennyi sikeres cím FELETT jár (db)</label>
              <input className="input" inputMode="numeric" value={bonusOver} onFocus={(e) => e.target.select()} onChange={(e) => setBonusOver(e.target.value)} placeholder="pl. 40" />
            </div>
            <div className="field">
              <label>XL sikerdíj összege (Ft / nap) — a sofőr és a rakodó is megkapja</label>
              <input className="input" inputMode="decimal" value={bonus} onFocus={(e) => e.target.select()} onChange={(e) => setBonus(e.target.value)} placeholder="üres = nincs sikerdíj" />
            </div>
          </div>
          <div className="tiny muted">
            {asBase
              ? 'A kezdeti díj a kiindulás: minden hónapra ez számít, amíg egy későbbi „ettől a hónaptól” emelés felül nem írja.'
              : `${addFrom.replace('-', '. ')}. hónaptól ez a díj számít minden későbbi hónapra is, amíg újra nem módosítod — nem kell havonta beírni. Az ez elé eső hónapok változatlanok maradnak.`}
            {' '}Zárolt hónapra nem lehet díjat állítani.
          </div>
          <button className="btn sm" disabled={save.isPending || !driver.trim() || !loader.trim()} onClick={() => save.mutate()}>
            {save.isPending ? 'Mentés…' : 'Mentés'}
          </button>
        </div>
      )}

      {error && <div className="alert error">{error}</div>}
      {/* LOG-22: kiinduló díj nélkül az első emelés ELŐTTI hónapok a jelenlegi díjjal számolnak — jelezzük */}
      {!base && rows.length > 0 && (
        <div className="alert warning tiny">Nincs kiinduló napidíj: a {rows[rows.length - 1].valid_from.slice(0, 7)} előtti hónapok a jelenlegi díjjal számolnak. Add meg a kiinduló díjat („minden korábbi hónapra”).</div>
      )}

      <div className="stack" style={{ gap: 6 }}>
        <div className="tiny muted" style={{ fontWeight: 700 }}>Emelések (onnantól érvényes, amíg újabb nincs)</div>
        {[...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, items]) => (
          <div key={year} className="stack" style={{ gap: 2 }}>
            <div className="small" style={{ fontWeight: 800, marginTop: 4 }}>{year}</div>
            {items.map((r) => {
              const idx = rows.indexOf(r)
              const prev = prevOf(idx)
              const dPct = prev ? pct(Number(prev.driver_day_rate), Number(r.driver_day_rate)) : null
              const lPct = prev ? pct(Number(prev.loader_day_rate), Number(r.loader_day_rate)) : null
              const month = MONTH_FROM[Number(r.valid_from.slice(5, 7)) - 1]
              const isActive = activeRow?.id === r.id
              const isFuture = r.valid_from > today
              return (
                <div key={r.id} className="between" style={{
                  padding: '6px 8px', borderRadius: 8,
                  background: isActive ? 'color-mix(in srgb, var(--primary) 10%, transparent)' : 'transparent',
                  opacity: isFuture ? 0.7 : 1,
                }}>
                  <div className="row" style={{ gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span className="small" style={{ fontWeight: isActive ? 800 : 600, minWidth: 86 }}>
                      {month}
                    </span>
                    <span className="small">
                      <Icon name="truck" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(r.driver_day_rate))}
                      {dPct && <span style={{ color: dPct.startsWith('+') ? 'var(--success)' : 'var(--danger)' }}> ({dPct})</span>}
                      <span className="muted"> · </span>
                      <Icon name="package" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(r.loader_day_rate))}
                      {lPct && <span style={{ color: lPct.startsWith('+') ? 'var(--success)' : 'var(--danger)' }}> ({lPct})</span>}
                      {Number(r.box_day_rate) > 0 && <><span className="muted"> · </span><Icon name="car" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(r.box_day_rate))}{Number(r.box_round2_day_rate) > 0 ? ` +${formatHuf(Number(r.box_round2_day_rate))} (második kör)` : ''}</>}
                      {Number(r.trainee_day_rate) > 0 && <><span className="muted"> · </span><Icon name="user" size={14} style={{ verticalAlign: -2 }} /> XL bet. {formatHuf(Number(r.trainee_day_rate))}</>}
                      {Number(r.box_trainee_day_rate) > 0 && <><span className="muted"> · </span><Icon name="user" size={14} style={{ verticalAlign: -2 }} /> Box bet. {formatHuf(Number(r.box_trainee_day_rate))}</>}
                      {Number(r.xl_bonus_amount) > 0 && <><span className="muted"> · </span><Icon name="trending-up" size={14} style={{ verticalAlign: -2 }} /> {r.xl_bonus_over} cím felett +{formatHuf(Number(r.xl_bonus_amount))}</>}
                    </span>
                    {isActive && <span className="badge primary">ekkor érvényes</span>}
                    {isFuture && <span className="badge warning">jövőbeli</span>}
                  </div>
                  {isAdmin && (
                    <ConfirmButton className="btn ghost sm auto" confirmLabel="Törlés" disabled={remove.isPending}
                      onConfirm={() => remove.mutate(r.id)} aria-label="Díj törlése"><Icon name="trash" size={16} /></ConfirmButton>
                  )}
                </div>
              )
            })}
          </div>
        ))}
        {base && (
          <div className="stack" style={{
            gap: 4, padding: '6px 8px', borderRadius: 8, opacity: 0.85,
            background: activeRow?.id === base.id ? 'color-mix(in srgb, var(--primary) 10%, transparent)' : 'transparent',
          }}>
            <div className="between" style={{ gap: 6 }}>
              <span className="small" style={{ fontWeight: 700 }}>kezdeti díj</span>
            <span className="row" style={{ gap: 6 }}>
              {activeRow?.id === base.id && <span className="badge primary">ekkor érvényes</span>}
              {isAdmin && (
                <button className="btn ghost sm auto" style={{ minHeight: 28, padding: '0 8px' }} title="Kezdeti díj módosítása"
                  onClick={() => { setAsBase(true); setDriver(String(base.driver_day_rate ?? 0)); setLoader(String(base.loader_day_rate ?? 0)); setBox(String(base.box_day_rate ?? 0)); setBox2(String(base.box_round2_day_rate ?? 0)); setTrainee(String(base.trainee_day_rate ?? 0)); setBoxTrainee(String(base.box_trainee_day_rate ?? 0)); setBonusOver(Number(base.xl_bonus_over) > 0 ? String(base.xl_bonus_over) : ''); setBonus(Number(base.xl_bonus_amount) > 0 ? String(base.xl_bonus_amount) : ''); setOpen(true); setError(null) }}>
                  <Icon name="pencil" size={14} />
                </button>
              )}
            </span>
            </div>
            <span className="small row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span><Icon name="truck" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(base.driver_day_rate))}</span>
              <span><Icon name="package" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(base.loader_day_rate))}</span>
              {Number(base.box_day_rate) > 0 && <span><Icon name="car" size={14} style={{ verticalAlign: -2 }} /> {formatHuf(Number(base.box_day_rate))}{Number(base.box_round2_day_rate) > 0 ? ` +${formatHuf(Number(base.box_round2_day_rate))}` : ''}</span>}
              {Number(base.trainee_day_rate) > 0 && <span><Icon name="user" size={14} style={{ verticalAlign: -2 }} /> XL bet. {formatHuf(Number(base.trainee_day_rate))}</span>}
              {Number(base.box_trainee_day_rate) > 0 && <span><Icon name="user" size={14} style={{ verticalAlign: -2 }} /> Box bet. {formatHuf(Number(base.box_trainee_day_rate))}</span>}
              {Number(base.xl_bonus_amount) > 0 && <span><Icon name="trending-up" size={14} style={{ verticalAlign: -2 }} /> {base.xl_bonus_over} cím felett +{formatHuf(Number(base.xl_bonus_amount))}</span>}
            </span>
          </div>
        )}
        {!base && isAdmin && (
          <div className="tiny muted">Nincs kezdeti díj: az „Emelés hónaptól” gombbal, a „Kezdeti (alap) díj” pipával adható meg.</div>
        )}
        {rows.length === 0 && <div className="tiny muted">Még nincs rögzített napidíj.</div>}
      </div>
      </>}
    </div>
  )
}

function PayrollCard({ row, ym, basis }: { row: PayrollRow; ym: string; basis: AdvanceBasis }) {
  return (
    <div className="card stack">
      <div className="between">
        <div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>
            {row.name}
            {row.status === 'invited' && <span className="badge warning" style={{ marginLeft: 6 }}>még nem regisztrált</span>}
            {row.status !== 'active' && row.status !== 'invited' && <span className="badge danger" style={{ marginLeft: 6 }}>letiltott</span>}
          </div>
          <div className="tiny muted">{row.workspace}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="muted tiny">Fizetés</div>
          <div className="num num-lg" style={{ color: row.total < 0 ? 'var(--danger)' : row.total > 0 ? 'var(--success)' : 'var(--text-dim)' }}>{formatHuf(row.total)}</div>
        </div>
      </div>

      <div className="grid-2 pay-grid small">
        {row.driverDays > 0 && <div className="between"><span className="muted">XL sofőrként</span><span>{row.driverDays} nap · {formatHuf(row.driverPay)}</span></div>}
        {row.loaderDays > 0 && <div className="between"><span className="muted">XL rakodóként</span><span>{row.loaderDays} nap · {formatHuf(row.loaderPay)}</span></div>}
        {(row.xlBonusDays ?? 0) > 0 && <div className="between"><span className="muted">XL sikerdíj</span><span>{row.xlBonusDays} nap · {formatHuf(row.xlBonusPay ?? 0)}</span></div>}
        {row.boxDays > 0 && <div className="between"><span className="muted">Box körök · alapdíj</span><span>{row.boxDays} db · {formatHuf(row.boxPay)}</span></div>}
        {row.boxRound2Days > 0 && <div className="between"><span className="muted">Box második körök</span><span>{row.boxRound2Days} db · {formatHuf(row.boxRound2Pay)}</span></div>}
        {row.boxTraineeDays > 0 && <div className="between"><span className="muted">Box betanulóként</span><span>{row.boxTraineeDays} nap · {formatHuf(row.boxTraineePay)}</span></div>}
        {row.traineeDays > 0 && <div className="between"><span className="muted">XL betanulóként</span><span>{row.traineeDays} nap · {formatHuf(row.traineePay)}</span></div>}
        <div className="between"><span className="muted">{basis === 'schedule' ? 'Beosztott nap' : 'Ledolgozott nap'}</span><span>{row.days}</span></div>
        <div className="between"><span className="muted">Alapbér</span><span>{formatHuf(row.base)}</span></div>
        {boxPayOf(row) > 0 && xlPayOf(row) > 0 && (
          <>
            <div className="between"><span className="muted">ebből AlzaBox</span><span>{formatHuf(boxPayOf(row))}</span></div>
            <div className="between"><span className="muted">ebből XL</span><span>{formatHuf(xlPayOf(row))}</span></div>
          </>
        )}
        <div className="between"><span className="muted">Előleg</span><span style={{ color: row.advances > 0 ? 'var(--warning)' : undefined }}>{row.advances > 0 ? '−' : ''}{formatHuf(row.advances)}</span></div>
        <div className="between"><span className="muted">Levonás</span><span style={{ color: row.deductions > 0 ? 'var(--danger)' : undefined }}>{row.deductions > 0 ? '−' : ''}{formatHuf(row.deductions)}</span></div>
      </div>

      {(row.futureDays ?? 0) > 0 && (
        <div className="tiny muted">Még hátra van a hónapból: {row.futureDays} beosztott nap · {formatHuf(row.futurePay ?? 0)} (a fenti összegben nincs benne)</div>
      )}

      {row.advanceItems.length > 0 && (
        <div className="stack" style={{ gap: 2 }}>
          <div className="tiny muted" style={{ fontWeight: 700 }}>Előlegek — csak itt látható, a bérlapra nem kerül rá</div>
          {row.advanceItems.map((a, i) => (
            <div key={i} className="between tiny">
              <span className="muted">{formatDate(a.date)}{a.reason ? ` · ${a.reason}` : ''}</span>
              <span style={{ color: 'var(--warning)' }}>−{formatHuf(a.amount)}</span>
            </div>
          ))}
        </div>
      )}

      <button className="btn secondary sm" onClick={() => openPayslip(row, ym, basis)}><Icon name="file-text" />Bérlap (nyomtatás / PDF)</button>
    </div>
  )
}
