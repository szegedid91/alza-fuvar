import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/fetchAll'
import { useWorkspace } from '../context/WorkspaceContext'
import { monthRange, roundDay } from '../lib/payroll'
import { monthTitle } from '../lib/calendar'
import { buildRoundsTable, exportRoundsXlsx, planKmResolver, type PlanVersionLike, type RoundShift } from '../lib/roundsExport'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import Icon from './Icon'

const PREFIX_KEY = 'alza-rounds-prefix'

// Napi járatszám a megbízó táblájának formátumában: útvonalanként, naponként
// DPO db (éjszakai indulás = 1. kör, az INDULÁS ESTÉJÉNEK napján) és SD db (same day, 5:30-as indulás = 2. kör).
// Forrás: a beosztás járatos sorai (ki melyik járatot melyik körben vitte).
export default function RoundsExportCard({ ym }: { ym: string }) {
  const { currentWorkspaceId, currentWorkspace } = useWorkspace()
  const [prefix, setPrefix] = useState(() => { try { return localStorage.getItem(PREFIX_KEY) ?? 'Budapest' } catch { return 'Budapest' } })
  const [busy, setBusy] = useState(false)
  const range = useMemo(() => monthRange(ym), [ym])

  const { data, isError, error } = useQuery({
    queryKey: ['rounds-export', 'v3', currentWorkspaceId, ym],
    enabled: !!currentWorkspaceId,
    queryFn: async () => {
      const ws = currentWorkspaceId!
      const [routesRes, versionsRes, shifts] = await Promise.all([
        supabase.from('route_names').select('id, code, active, is_relief, valid_from, valid_to').eq('workspace_id', ws),
        // a járat-tervek feltöltései: ebből jön, melyik napon hány km volt a járat
        supabase.from('route_plan_versions').select('route_id, source, imported_at, plan_km').eq('workspace_id', ws),
        fetchAll((f, t) => supabase.from('shifts').select('work_date, round, route_id, driver_id, loader_id, is_box, car:cars(category:car_categories(box_sheet))')
          // a hónap utáni nap is kell: annak az éjszakai (DPO) köre a hónap utolsó estéjén indul
          .eq('workspace_id', ws).gte('work_date', range.start).lte('work_date', range.endExclusive).order('id').range(f, t)),
      ])
      if (routesRes.error) throw routesRes.error
      if (versionsRes.error) throw versionsRes.error
      // Minden kör a SAJÁT naptári napján: a DPO (éjszakai) az indulás estéjén, az SD (reggeli) a reggel napján
      const rows: RoundShift[] = (shifts ?? []).map((s) => {
        const isBox = s.is_box ?? !!(s.car as unknown as { category: { box_sheet: boolean } | null } | null)?.category?.box_sheet
        return { work_date: roundDay({ ...s, is_box: isBox, trainee_id: null }), round: s.round, route_id: s.route_id, staffed: !!(s.driver_id || s.loader_id), isBox }
      })
      return { routes: routesRes.data ?? [], shifts: rows, versions: (versionsRes.data ?? []) as PlanVersionLike[] }
    },
  })

  const table = useMemo(() => (data ? buildRoundsTable(ym, data.routes, data.shifts, prefix, planKmResolver(data.versions)) : null), [data, ym, prefix])
  const km = (n: number) => n.toLocaleString('hu-HU', { maximumFractionDigits: 1 })
  const hasRounds = !!table && table.dpoTotal + table.sdTotal > 0

  function changePrefix(v: string) {
    setPrefix(v)
    try { localStorage.setItem(PREFIX_KEY, v) } catch { /* privát mód: csak erre a megnyitásra szól */ }
  }

  async function download() {
    if (!table) return
    setBusy(true)
    try { await exportRoundsXlsx(table, `jaratszam_${ym}.xlsx`, `${currentWorkspace?.name ? `${currentWorkspace.name} — ` : ''}napi járatszám · ${monthTitle(ym)}`) }
    catch (e) { toast.error('Az export nem sikerült: ' + errMsg(e, 'ismeretlen hiba')) }
    finally { setBusy(false) }
  }

  return (
    <div className="card stack">
      <div className="card-title" style={{ margin: 0 }}><Icon name="map" />Napi járatszám — {monthTitle(ym)}</div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Útvonalanként és naponként hány kör ment: <strong>DPO</strong> = éjszakai kör, az indulás estéjének napján; <strong>SD</strong> = reggeli kör (same day, 5:30-as indulás), a reggel napján.
        A beosztás járatos soraiból számol; a letöltött Excel a megbízó táblájának elrendezését követi: felül a darabszámok, alatta a <strong>KM</strong> blokk (a járat aznap érvényes terv szerinti hossza, körönként). Formázva: színes fejléc, árnyalt hétvégék, kiemelt összesítők.
      </p>
      {isError && <div className="alert error">A járatszám nem tölthető be: {errMsg(error, 'ismeretlen hiba')}</div>}
      {!data && !isError && <div className="tiny muted">Betöltés…</div>}
      {table && !hasRounds && <div className="tiny muted">Ebben a hónapban nincs járatos beosztás.</div>}
      {table && hasRounds && (
        <div>
          <div className="between tiny muted" style={{ padding: '2px 0' }}><span>Útvonal</span><span>DPO db · SD db{table.hasKm ? ' — DPO km · SD km' : ''}</span></div>
          {table.rows.map((r) => (
            <div key={r.label} className="between small" style={{ padding: '3px 0' }}>
              <span>{r.label}</span><span className="num">{r.dpoTotal} · {r.sdTotal}{table.hasKm ? <span className="muted"> — {km(r.dpoKmTotal)} · {km(r.sdKmTotal)}</span> : null}</span>
            </div>
          ))}
          <div className="between small" style={{ padding: '5px 0 0', borderTop: '1px solid var(--border)', fontWeight: 700 }}>
            <span>Összesen</span><span className="num">{table.dpoTotal} · {table.sdTotal}{table.hasKm ? <span> — {km(table.dpoKmTotal)} · {km(table.sdKmTotal)}</span> : null}</span>
          </div>
          {!table.hasKm && <div className="tiny muted">A KM blokkhoz nincs km-adat: töltsd fel a járat-tervet a Járatok oldalon.</div>}
        </div>
      )}
      <div className="field">
        <label>Útvonalnév előtagja a táblában</label>
        <input className="input" value={prefix} maxLength={30} onChange={(e) => changePrefix(e.target.value)} placeholder="pl. Budapest" />
        <div className="tiny muted">A sorok neve: „{prefix.trim() ? `${prefix.trim()} G` : 'G'}”. Üresen hagyva csak a járat betűjele.</div>
      </div>
      <button className="btn secondary sm" disabled={!hasRounds || busy} onClick={() => void download()}>
        <Icon name="file-text" />{busy ? 'Készül…' : 'Járatszám-tábla letöltése (Excel)'}
      </button>
    </div>
  )
}
