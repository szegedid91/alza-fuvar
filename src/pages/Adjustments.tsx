import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { useMembers } from '../hooks/useMembers'
import { todayISO, formatDate, formatHuf, adjustmentTypeLabel, parseHuf, isCrewRole, memberLabel } from '../lib/labels'
import { resolveNames } from '../lib/names'
import { sumAdvances, monthRange, currentYm, buildDayComps, payForDay, rateSetOf, advanceCoverage, advanceLimitError, advanceDays, defaultDateForMonth, accountingDate, accountingView, type AdvanceBasis } from '../lib/payroll'
import { readPayBasis, savePayBasis } from '../lib/payBasis'
import { openReceipt } from '../lib/receipt'
import { monthTitle, shiftMonth } from '../lib/calendar'
import ConfirmButton from '../components/ConfirmButton'
import PersonPicker from '../components/PersonPicker'
import type { Enums } from '../lib/database.types'
import { toast } from '../lib/toast'
import Icon from '../components/Icon'
import { errMsg } from '../lib/errors'

// Gyakori összegek egy koppintásra (készpénzes előleg)
const QUICK_AMOUNTS = [5000, 10000, 20000, 50000]

const RATE_COLS = 'driver_day_rate, loader_day_rate, trainee_day_rate, box_day_rate, box_trainee_day_rate, box_round2_day_rate'
const WEEKDAYS = ['V', 'H', 'K', 'Sze', 'Cs', 'P', 'Szo']
// '2026-11-03' → '11.03. K' (rövid nap-címke a kijelölő gombokra és a tétel-listába)
const COMPANY_KEY = 'alza-quality-company' // a kifizető cég neve — közös a napi minőségjelentéssel
function shortDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}. ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`
}

// Egy előleg-tétel a bizonylat nyomtatásához
interface ReceiptRow { id: string; amount: number | string; work_date: string; paid_on: string | null; covered_dates: string[] | null; reason: string | null; name: string; by: string | null }

export default function Adjustments() {
  const { profile } = useAuth()
  const { currentWorkspaceId, currentWorkspace } = useWorkspace()
  const qc = useQueryClient()
  const { data: members } = useMembers()

  const [userId, setUserId] = useState('')
  const [date, setDate] = useState(todayISO())
  // A hónap, amelyikre a tétel szól — léptethető; a tétel dátuma mindig ebbe a hónapba esik
  const [ym, setYm] = useState(currentYm())
  // Miből adható előleg: becsekkolt napokból (a bérszámítás alapja) vagy a beosztás napjaiból
  // (közös beállítás a Bérszámítással)
  const [basis, setBasis] = useState<AdvanceBasis>(() => readPayBasis())
  // Előlegnél a dátum a KIFIZETÉS napja (ez áll a bizonylaton) — független attól, melyik hónap napjaira szól
  const [paidOn, setPaidOn] = useState(todayISO())
  const [company, setCompany] = useState(() => { try { return localStorage.getItem(COMPANY_KEY) ?? 'Utód zrt.' } catch { return 'Utód zrt.' } })
  // A legutóbb rögzített előleg — innen egy koppintással nyomtatható a bizonylat
  const [lastSaved, setLastSaved] = useState<ReceiptRow | null>(null)
  const [amount, setAmount] = useState('')
  const [type, setType] = useState<Enums<'adjustment_type'>>('advance')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Előlegnél: mely ledolgozott napokat fizeti ki ez a tétel (több is jelölhető)
  const [selDays, setSelDays] = useState<string[]>([])
  // A lista alapból a kiválasztott munkatársra szűr (előleg rögzítésekor
  // látszik, mennyit vett fel eddig a hónapban) — egy koppintással az összes
  const [showAll, setShowAll] = useState(false)

  // Csak munkatársnak van napidíjas bére — a vezetők nem kaphatnak előleget/levonást itt
  const crew = (members ?? []).filter((m) => isCrewRole(m.role))
  const crewOptions = useMemo(() => (members ?? []).filter((m) => isCrewRole(m.role)).map((m) => ({ id: m.id, label: memberLabel(m) })).sort((a, b) => a.label.localeCompare(b.label, 'hu')), [members])

  const { data: list } = useQuery({
    queryKey: ['adjustments', currentWorkspaceId],
    enabled: !!currentWorkspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('adjustments')
        .select('*, user:profiles!adjustments_user_id_fkey(full_name)')
        .eq('workspace_id', currentWorkspaceId!)
        .order('work_date', { ascending: false }).order('created_at', { ascending: false }).limit(60)
      if (error) throw error
      const rows = data ?? []
      // Ki rögzítette — a profiles-t a névfeloldó RPC-n át (csak nevek)
      const names = await resolveNames(rows.map((r) => r.created_by))
      return rows.map((r) => ({ ...r, _by: r.created_by ? names[r.created_by] ?? null : null }))
    },
  })

  // LOG-10: a kiválasztott munkatárs HAVI tételei külön, korlát nélkül — a 60-as listából
  // kieshettek a korábbi e havi előlegei, és a vezető túl alacsony összeget látott.
  // A hónap a hónap-léptetőből jön; a dátum mező átírása a hónapot is átviszi.
  function changeMonth(next: string) {
    if (next > currentYm()) return
    setYm(next); setDate(defaultDateForMonth(next, todayISO())); setError(null)
  }
  function changeDate(v: string) {
    setDate(v)
    if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v.slice(0, 7) <= currentYm()) setYm(v.slice(0, 7))
  }
  function changeBasis(b: AdvanceBasis) { setBasis(b); savePayBasis(b) }
  function changeCompany(v: string) {
    setCompany(v)
    try { localStorage.setItem(COMPANY_KEY, v) } catch { /* privát mód: csak erre a megnyitásra szól */ }
  }
  // Átvételi bizonylat nyomtatása egy előleg-tételről (két példány egy lapon)
  function printReceipt(a: ReceiptRow) {
    openReceipt({
      id: a.id, company, recipient: a.name, amount: Number(a.amount),
      paidOn: a.paid_on ?? a.work_date, ym: a.work_date.slice(0, 7),
      coveredDates: a.covered_dates ?? [], reason: a.reason, paidBy: a.by,
    })
  }
  const { data: monthRows, isError: monthRowsError } = useQuery({
    queryKey: ['adjustments', 'month', currentWorkspaceId, userId, ym],
    enabled: !!currentWorkspaceId && !!userId,
    queryFn: async () => {
      const { start, endExclusive } = monthRange(ym)
      const { data, error } = await supabase.from('adjustments').select('type, amount, work_date, covered_dates')
        .eq('workspace_id', currentWorkspaceId!).eq('user_id', userId).gte('work_date', start).lt('work_date', endExclusive)
      if (error) throw error
      return data ?? []
    },
  })

  // A kiválasztott munkatárs becsekkolásai és beosztásai a hónapban, a hónapra érvényes napidíjjal —
  // a napi díj ugyanazzal a számítással készül, mint a Bérszámításban (szerep a beosztásból)
  const { data: monthData, isError: workedError } = useQuery({
    queryKey: ['adjustments', 'worked', 'v3', currentWorkspaceId, userId, ym],
    enabled: !!currentWorkspaceId && !!userId,
    queryFn: async () => {
      const { start, endExclusive } = monthRange(ym)
      // A hónap UTÁNI nap is kell (lte): annak az éjszakai köre a hónap utolsó estéjén indul, tehát ide számít
      const [ci, sh, ws, hist] = await Promise.all([
        supabase.from('check_ins').select('user_id, work_date')
          .eq('workspace_id', currentWorkspaceId!).eq('user_id', userId).gte('work_date', start).lte('work_date', endExclusive),
        supabase.from('shifts').select('driver_id, loader_id, trainee_id, work_date, round, is_box, car:cars(category:car_categories(box_sheet))')
          .eq('workspace_id', currentWorkspaceId!)
          .or(`driver_id.eq.${userId},loader_id.eq.${userId},trainee_id.eq.${userId}`).gte('work_date', start).lte('work_date', endExclusive),
        supabase.from('workspaces').select(RATE_COLS).eq('id', currentWorkspaceId!).maybeSingle(),
        supabase.from('workspace_rate_history').select(RATE_COLS)
          .eq('workspace_id', currentWorkspaceId!).lte('valid_from', start).order('valid_from', { ascending: false }).limit(1),
      ])
      for (const r of [ci, sh, ws, hist]) if (r.error) throw r.error
      const rate = hist.data?.[0] ? rateSetOf(hist.data[0]) : ws.data ? rateSetOf(ws.data) : undefined
      // Elszámolási nézet: minden kör a saját naptári napján (az éjszakai az indulás estéjén) — ugyanaz, mint a Bér oldalon
      const view = accountingView(sh.data ?? [], ci.data ?? [], { start, endExclusive })
      return { checkins: [...new Set(view.checkins.map((c) => c.work_date))], shifts: view.shifts, rate }
    },
  })
  // A napok, amelyekből előleg adható — a választott alap szerint (becsekkolás / beosztás)
  const worked = useMemo(() => {
    if (!monthData) return null
    const comps = buildDayComps(monthData.shifts)
    const checked = new Set(monthData.checkins)
    return advanceDays(basis, userId, monthData.checkins, monthData.shifts, todayISO()).map((d) => {
      const p = payForDay(comps.get(`${userId}|${d}`), monthData.rate)
      return { date: d, rate: p.rate, label: p.label, checkedIn: checked.has(d) }
    })
  }, [monthData, basis, userId])
  // a már kiadott előlegek listája NÉLKÜL nincs fedezet-számítás (üres listával 0% kifizetettnek látszana,
  // és a korlát fölötti előleg is menthető lenne)
  const coverage = worked && monthRows ? advanceCoverage(worked, monthRows) : null
  const dayWord = basis === 'schedule' ? 'beosztott' : 'ledolgozott'
  const noCheckin = basis === 'schedule' ? (worked ?? []).filter((w) => !w.checkedIn).length : 0

  // Másik munkatárs / hónap / típus / alap → a nap-kijelölés nem vihető át
  useEffect(() => { setSelDays([]) }, [userId, ym, type, basis])
  useEffect(() => { setLastSaved(null) }, [userId, type])

  // Nap ki-/bejelölése: az összeg a kijelölt napok díja (de legfeljebb a még adható előleg —
  // így a korábbi, nap-megjelölés nélküli előleg is „ráilleszthető” a napokra)
  function applyDays(next: string[]) {
    setSelDays(next)
    setError(null)
    const sum = (worked ?? []).filter((w) => next.includes(w.date)).reduce((x, w) => x + w.rate, 0)
    if (next.length === 0) setAmount('')
    else if (sum > 0) setAmount(String(coverage && coverage.workedValue > 0 ? Math.min(sum, coverage.remaining) : sum))
  }
  const toggleDay = (d: string) => applyDays(selDays.includes(d) ? selDays.filter((x) => x !== d) : [...selDays, d])

  // Téves tétel törlése (zárolt hónapban a trigger tiltja — a hibát mutatjuk)
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('adjustments').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => { toast.success('Tétel törölve.'); void qc.invalidateQueries({ queryKey: ['adjustments'] }) },
    onError: (e) => toast.error('Nem törölhető: ' + (errMsg(e, 'ismeretlen hiba'))),
  })

  const add = useMutation({
    mutationFn: async () => {
      const amt = parseHuf(amount) // forint: „50.000” = 50 000 Ft
      // Negatív előleg/levonás fordítva hatna a bérre — csak pozitív összeg mehet
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Érvénytelen összeg — pozitív számot adj meg.')
      // LOG-24: üres vagy jövőbeli dátum nem mehet (jövő hónapba könyvelt előleg)
      const isAdvance = type === 'advance'
      const given = isAdvance ? paidOn : date
      if (!/^\d{4}-\d{2}-\d{2}$/.test(given) || given > todayISO()) throw new Error(isAdvance ? 'Érvénytelen kifizetési nap — mai vagy korábbi napot adj meg.' : 'Érvénytelen dátum — mai vagy korábbi napot adj meg.')
      if (!isAdvance && date.slice(0, 7) !== ym) throw new Error(`A dátum nem a kiválasztott hónapba (${monthTitle(ym)}) esik.`)
      // Előlegnél a kifizetés napja külön tárolódik; az elszámolás a kiválasztott hónapba megy
      const workDate = isAdvance ? accountingDate(ym, paidOn) : date
      // Előleg legfeljebb a már ledolgozott, még ki nem fizetett napok értékéig adható
      if (type === 'advance') {
        if (!coverage) throw new Error('A napok még nem töltődtek be — próbáld újra.')
        const limit = advanceLimitError(amt, coverage, formatHuf, dayWord)
        if (limit) throw new Error(limit)
      }
      const { data, error } = await supabase.from('adjustments').insert({
        workspace_id: currentWorkspaceId!, user_id: userId, work_date: workDate,
        paid_on: isAdvance ? paidOn : null,
        amount: amt,
        type, reason: reason.trim() || null, created_by: profile!.id,
        covered_dates: isAdvance && selDays.length > 0 ? [...selDays].sort() : null,
      }).select('id, type, amount, work_date, paid_on, covered_dates, reason').single()
      if (error) throw error
      return data
    },
    onSuccess: (row) => {
      const who = members?.find((m) => m.id === userId)
      const name = who ? who.full_name || who.email || 'Munkatárs' : 'Munkatárs'
      toast.success(`${type === 'advance' ? 'Előleg' : 'Levonás'} rögzítve — ${name}`)
      setLastSaved(row.type === 'advance' ? { ...row, name, by: profile?.full_name || profile?.email || null } : null)
      setAmount(''); setReason(''); setError(null); setSelDays([])
      void qc.invalidateQueries({ queryKey: ['adjustments'] })
    },
    onError: (e) => setError(errMsg(e, 'Hiba')),
  })

  const canSave = !!userId && !!amount && !add.isPending && (type !== 'advance' || !!coverage)

  return (
    <div className="stack">
      <h2>Előleg / levonás — {currentWorkspace?.name}</h2>

      <div className="card stack primary">
        <div className="card-title" style={{ margin: 0 }}><Icon name="wallet" />Új tétel</div>
        {/* Hónap-léptető: melyik hónapra szól a tétel (a napok és az eddigi előlegek is erre a hónapra látszanak) */}
        <div className="between">
          <button type="button" className="icon-btn" aria-label="Előző hónap" onClick={() => changeMonth(shiftMonth(ym, -1))}><Icon name="chevron-left" /></button>
          <div className="small" style={{ fontWeight: 700 }}><Icon name="calendar" size={16} style={{ verticalAlign: -3 }} /> {monthTitle(ym)}</div>
          <button type="button" className="icon-btn" aria-label="Következő hónap" disabled={ym >= currentYm()} style={{ opacity: ym >= currentYm() ? 0.35 : 1 }} onClick={() => changeMonth(shiftMonth(ym, 1))}><Icon name="chevron-right" /></button>
        </div>
        <div className="field">
          <label>Munkatárs</label>
          {/* Kereshető: gépelésre szűkül a lista (ékezet nélkül is), koppintásra választ */}
          <PersonPicker value={userId} options={crewOptions} placeholder="Keresés név szerint…" onChange={setUserId} />
        </div>
        <div className="field">
          <label>Típus</label>
          {/* Két választás → kapcsoló, nem legördülő (egy koppintás, látszik mindkettő) */}
          <div className="tabs" style={{ margin: 0 }}>
            <button type="button" className={type === 'advance' ? 'active' : ''} onClick={() => setType('advance')}><Icon name="banknote" size={18} />Előleg</button>
            <button type="button" className={type === 'deduction' ? 'active' : ''} onClick={() => setType('deduction')}><Icon name="minus" size={18} />Levonás</button>
          </div>
          <div className="tiny muted">
            {type === 'advance'
              ? 'Előleg: a hónap közben felvett pénz — a bérlapon nem látszik, a kifizetéskor számolódik el.'
              : 'Levonás: a bérből levont összeg (pl. kár) — a bérlapon indokkal szerepel.'}
          </div>
        </div>
        {userId && type === 'advance' && (
          <div className="field">
            <label>{basis === 'schedule' ? 'Beosztott napok' : 'Ledolgozott napok'} — {monthTitle(ym)}</label>
            <div className="tabs" style={{ margin: 0 }}>
              <button type="button" className={basis === 'checkin' ? 'active' : ''} onClick={() => changeBasis('checkin')}><Icon name="check-circle" size={18} />Becsekkolás szerint</button>
              <button type="button" className={basis === 'schedule' ? 'active' : ''} onClick={() => changeBasis('schedule')}><Icon name="calendar" size={18} />Beosztás szerint</button>
            </div>
            <div className="tiny muted">
              {basis === 'checkin'
                ? 'Azok a napok, amikor becsekkolt — a bérszámítás is ezeket fizeti.'
                : 'Azok a napok, amikre be volt osztva (a mai napig) — akkor is, ha nem csekkolt be.'}
            </div>
            {workedError && <div className="alert error">A napok nem tölthetők be — előleg most nem rögzíthető.</div>}
            {monthRowsError && <div className="alert error">A hónap eddigi előlegeit nem sikerült betölteni — addig nem rögzíthető új előleg. Frissítsd az oldalt.</div>}
            {!workedError && !monthRowsError && !coverage && <div className="tiny muted">Betöltés…</div>}
            {coverage && coverage.workedCount === 0 && <div className="tiny muted">{basis === 'schedule' ? 'Ebben a hónapban a mai napig nincs beosztott napja.' : 'Ebben a hónapban még nincs ledolgozott (becsekkolt) napja.'}</div>}
            {coverage && noCheckin > 0 && <div className="alert info">{noCheckin} beosztott napon nem csekkolt be (a gombon „nincs csekk”). A bérszámítás a becsekkolt napokat fizeti — ezekre a napokra adott előleg csak akkor térül meg, ha a nap a bérbe is bekerül.</div>}
            {coverage && coverage.workedCount > 0 && (
              <>
                <div className="between small">
                  <span><strong style={{ fontSize: 18 }}>{coverage.percent}%</strong> kifizetve előlegként</span>
                  <span className="muted">{coverage.workedValue > 0 ? `${formatHuf(coverage.advanced)} / ${formatHuf(coverage.workedValue)}` : `${coverage.paidCount} / ${coverage.workedCount} nap`}</span>
                </div>
                <div className="progress" style={{ marginTop: 0 }}><div style={{ width: `${coverage.percent}%` }} /></div>
                <div className="tiny muted">
                  {coverage.paidCount} / {coverage.workedCount} nap megjelölve fizetettnek
                  {coverage.workedValue > 0 ? <> · még adható: <strong>{formatHuf(coverage.remaining)}</strong></> : ' · nincs beállított napidíj'}
                </div>
                <div className="chips">
                  {(worked ?? []).map((w) => {
                    const paid = coverage.paidDates.has(w.date)
                    const sel = selDays.includes(w.date)
                    return (
                      <button key={w.date} type="button" disabled={paid} aria-pressed={sel}
                        className={`chip day-chip ${sel ? 'active' : ''} ${paid ? 'paid' : ''}`}
                        title={`${w.label}${paid ? ' — már kifizetve' : ''}${w.checkedIn ? '' : ' — nem csekkolt be'}`}
                        onClick={() => toggleDay(w.date)}>
                        <span className="row" style={{ gap: 4 }}>{paid && <Icon name="check" size={14} />}{shortDay(w.date)}</span>
                        {/* a nap díja a már kifizetett napon is látszik, kicsiben */}
                        <span className="day-chip-sub">{paid ? `fizetve${w.rate > 0 ? ` · ${formatHuf(w.rate)}` : ''}` : w.rate > 0 ? formatHuf(w.rate) : w.label}{!paid && !w.checkedIn ? ' · nincs csekk' : ''}</span>
                      </button>
                    )
                  })}
                </div>
                {(() => {
                  const unpaid = (worked ?? []).filter((w) => !coverage.paidDates.has(w.date)).map((w) => w.date)
                  if (unpaid.length === 0) return <div className="tiny muted">Minden {dayWord} napja meg van jelölve fizetettnek.</div>
                  return (
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="link-btn" style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }} onClick={() => applyDays(unpaid)}>
                        Mind kijelölése ({unpaid.length} nap)
                      </button>
                      {selDays.length > 0 && (
                        <button type="button" className="link-btn" style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }} onClick={() => applyDays([])}>
                          Kijelölés törlése
                        </button>
                      )}
                    </div>
                  )
                })()}
                <div className="tiny muted">
                  {selDays.length > 0
                    ? `${selDays.length} nap kijelölve — rögzítés után ezek fizetettnek számítanak.`
                    : 'Koppints azokra a napokra, amelyeket ezzel az előleggel kifizetsz — az összeg magától kitöltődik.'}
                </div>
              </>
            )}
          </div>
        )}
        <div className="field">
          <label>Összeg (Ft)</label>
          <input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10 000" />
          <div className="chips">
            {QUICK_AMOUNTS.map((q) => (
              <button key={q} type="button" className="chip" style={{ minHeight: 34, padding: '4px 10px' }} onClick={() => setAmount(String(q))}>
                {formatHuf(q)}
              </button>
            ))}
          </div>
        </div>
        {type === 'advance' ? (
          <div className="field">
            <label>Kifizetés napja</label>
            <input className="input" type="date" value={paidOn} max={todayISO()} onChange={(e) => setPaidOn(e.target.value)} />
            <div className="tiny muted">Az a nap, amikor a pénzt átadod — ez kerül a bizonylatra. A tétel a(z) {monthTitle(ym)} havi bérben számolódik el.</div>
          </div>
        ) : (
          <div className="field">
            <label>Dátum</label>
            <input className="input" type="date" value={date} max={todayISO()} onChange={(e) => changeDate(e.target.value)} />
            <div className="tiny muted">A tétel a(z) {monthTitle(ym)} havi bérben számolódik el.</div>
          </div>
        )}
        <div className="field">
          <label>Indok</label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="pl. előleg készpénzben" />
        </div>
        {type === 'advance' && (
          <div className="field">
            <label>Kifizető (cég) neve a bizonylaton</label>
            <input className="input" value={company} maxLength={60} onChange={(e) => changeCompany(e.target.value)} placeholder="pl. Utód zrt." />
          </div>
        )}
        {error && <div className="alert error">{error}</div>}
        {lastSaved && (
          <div className="alert success stack" style={{ gap: 8 }}>
            <div>Előleg rögzítve: <strong>{lastSaved.name}</strong> · {formatHuf(Number(lastSaved.amount))} · kifizetve {formatDate(lastSaved.paid_on ?? lastSaved.work_date)}</div>
            <button type="button" className="btn secondary sm" onClick={() => printReceipt(lastSaved)}><Icon name="printer" />Átvételi bizonylat nyomtatása</button>
          </div>
        )}
        {/* Bért érintő művelet — két koppintás, mint a többi véglegesítésnél */}
        <ConfirmButton className="btn" confirmLabel={`Biztos? ${type === 'advance' ? 'Előleg' : 'Levonás'} rögzítése`} disabled={!canSave} onConfirm={() => add.mutate()}>
          <Icon name="check" />{add.isPending ? 'Mentés…' : 'Rögzítés'}
        </ConfirmButton>
      </div>

      {(() => {
        const all = list ?? []
        const selected = userId && !showAll ? crew.find((m) => m.id === userId) : null
        const shown = selected ? all.filter((a) => a.user_id === userId) : all
        // A kiválasztott munkatárs e havi előlege — rögzítés előtt jó látni (teljes havi lista, LOG-10)
        const monthAdv = selected ? sumAdvances(monthRows ?? [], ym) : 0
        if (all.length === 0) return null
        const otherCount = shown.filter((a) => a.work_date.slice(0, 7) !== ym).length
        return (
          <div className="card stack">
            <div className="between">
              <div className="card-title" style={{ margin: 0 }}><Icon name="history" />{selected ? 'Tételei' : 'Legutóbbi tételek'}</div>
              {userId && (
                <button className="link-btn" type="button" style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? 'Csak a kiválasztott' : 'Összes munkatárs'}
                </button>
              )}
            </div>
            {selected && (
              <div className="tiny muted">
                {selected.full_name || selected.email} · {monthTitle(ym)}: felvett előleg <strong>{formatHuf(monthAdv)}</strong>
                {coverage && coverage.workedCount > 0 && <> · a {dayWord} napok <strong>{coverage.percent}%</strong>-a kifizetve</>}
              </div>
            )}
            {shown.length === 0 && <div className="tiny muted">Nincs rögzített tétel ennél a munkatársnál.</div>}
            {otherCount > 0 && <div className="tiny muted">Halványan: nem a(z) {monthTitle(ym)} havi tétel.</div>}
            {shown.map((a) => {
              // Más hónapban elszámolt tétel halványan — a fenti havi összegbe nem számít bele
              const rowYm = a.work_date.slice(0, 7)
              const other = rowYm !== ym
              return (
              <div key={a.id} className={`between${other ? ' adj-other' : ''}`} style={{ gap: 8 }}>
                <div className="adj-info" style={{ minWidth: 0 }}>
                  <div className="small" style={{ fontWeight: 600 }}>{(a.user as unknown as { full_name: string | null } | null)?.full_name ?? 'Ismeretlen'}</div>
                  <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.type === 'advance' ? `Kifizetve: ${formatDate(a.paid_on ?? a.work_date)}` : formatDate(a.work_date)}
                    {other || (a.paid_on && a.paid_on.slice(0, 7) !== rowYm) ? ` · ${monthTitle(rowYm)} havi elszámolás` : ''}
                    {a.reason ? ` · ${a.reason}` : ''}{a._by ? ` · ${a._by}` : ''}
                  </div>
                  {a.covered_dates && a.covered_dates.length > 0 && (
                    <div className="tiny muted">Fizetett napok ({a.covered_dates.length}): {a.covered_dates.map(shortDay).join(', ')}</div>
                  )}
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  <span className={`badge ${a.type === 'advance' ? 'money' : 'danger'}`}>
                    {a.type === 'deduction' ? '−' : ''}{formatHuf(Number(a.amount))}
                    <span className="muted" style={{ fontWeight: 500 }}>{adjustmentTypeLabel[a.type].toLowerCase()}</span>
                  </span>
                  {a.type === 'advance' && (
                    <button type="button" className="btn ghost sm" title="Átvételi bizonylat nyomtatása" aria-label="Átvételi bizonylat nyomtatása"
                      style={{ minHeight: 34, padding: '4px 8px' }}
                      onClick={() => printReceipt({ ...a, name: (a.user as unknown as { full_name: string | null } | null)?.full_name ?? 'Ismeretlen', by: a._by })}>
                      <Icon name="printer" size={16} />
                    </button>
                  )}
                  <ConfirmButton className="btn ghost sm" confirmLabel="Törlés?" title="Tétel törlése" disabled={remove.isPending}
                    style={{ minHeight: 34, padding: '4px 8px' }}
                    onConfirm={() => remove.mutate(a.id)}>
                    <Icon name="trash" size={16} />
                  </ConfirmButton>
                </div>
              </div>
              )
            })}
          </div>
        )
      })()}
    </div>
  )
}
