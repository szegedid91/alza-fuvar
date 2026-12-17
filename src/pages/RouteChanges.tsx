import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useRoutes } from '../hooks/useRoutes'
import { resolveNames } from '../lib/names'
import { formatDateTime } from '../lib/labels'
import { workDayISO } from '../lib/workDay'
import { dotDate, groupByValidity, PHASE_LABEL, validityText } from '../lib/routeValidity'
import { boxLabel, diffUploads, flowCounts, groupUploads, routeMatrix, uploadStart, withCarriedRoutes, hm, type MatrixCell, type PlanVersion, type RouteMatrix, type RouteMeta, type Upload, type UploadDiff } from '../lib/routeHistory'
import Icon from '../components/Icon'
import Skeleton from '../components/Skeleton'
import { errMsg } from '../lib/errors'

// Járat-változások (admin): melyik járat mikor él, és feltöltésről feltöltésre mi változott benne.
// Járatonként EGY SOR, feltöltésenként egy oszlop — 15 járatnál is olvasható (nem színek különböztetik meg a járatokat).
export default function RouteChanges() {
  const { currentWorkspaceId } = useWorkspace()
  const { data: routeNames } = useRoutes()
  const [sel, setSel] = useState<string | null>(null)
  const [allUploads, setAllUploads] = useState(false)
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['route-plan-versions', currentWorkspaceId],
    enabled: !!currentWorkspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('route_plan_versions').select('id, route_id, code, source, imported_at, imported_by, planned_start, planned_end, stops, plan_km, back_km')
        .eq('workspace_id', currentWorkspaceId!).order('imported_at')
      if (error) throw error
      const versions = (data ?? []) as unknown as PlanVersion[]
      const names = await resolveNames(versions.map((v) => v.imported_by).filter((x): x is string => !!x))
      return { versions, names }
    },
  })
  const metas: RouteMeta[] | undefined = routeNames
  // a feltöltésből kimaradt, de élő járatok az előző állapotukkal számítanak; a megszűntek kikerülnek
  const uploads = useMemo(() => withCarriedRoutes(groupUploads(data?.versions ?? []), metas), [data, metas])
  const starts = useMemo(() => groupUploads(data?.versions ?? []).map((u) => uploadStart(u, metas)), [data, metas])
  const diffs = useMemo(() => uploads.map((u, i) => diffUploads(i > 0 ? uploads[i - 1] : null, u)), [uploads])
  const matrix = useMemo(() => routeMatrix(uploads, metas), [uploads, metas])
  const groups = useMemo(() => groupByValidity((routeNames ?? []).filter((r) => !r.is_relief), workDayISO()), [routeNames])

  if (isLoading || !routeNames) return <div className="stack"><h2>Járat-változások</h2><Skeleton rows={6} /></div>
  if (isError) return <div className="stack"><h2>Járat-változások</h2><div className="alert error">{errMsg(error, 'Nem sikerült betölteni')}</div></div>
  if (uploads.length === 0) return (
    <div className="stack"><h2>Járat-változások</h2>
      <div className="empty"><span className="ico"><Icon name="map" size={40} /></span>Még nincs betöltött járatterv. <Link to="/jaratok">Járatok</Link></div>
    </div>
  )
  const found = sel ? uploads.findIndex((u) => u.key === sel) : -1
  const selIdx = found >= 0 ? found : uploads.length - 1
  const newestFirst = uploads.map((_, i) => i).reverse()
  const shown = allUploads ? newestFirst : newestFirst.filter((i, n) => n < 4 || i === selIdx)

  return (
    <div className="stack rch">
      <h2>Járat-változások</h2>

      <div className="card stack" style={{ gap: 0 }}>
        <div className="between" style={{ marginBottom: 4 }}>
          <div className="card-title" style={{ margin: 0 }}><Icon name="calendar" />Melyik járat mikor él</div>
          <Link to="/jaratok" className="tiny">Dátumok a Járatoknál</Link>
        </div>
        {groups.map((g) => (
          <div key={g.key} className="rch-phase">
            <div className="small"><strong>{PHASE_LABEL[g.phase]}</strong><div className="tiny muted">{validityText(g) || (g.phase === 'live' ? 'nincs utolsó nap megadva' : 'nincs dátum megadva')}</div></div>
            <div className="chips" style={{ gap: 6 }}>{g.routes.map((r) => <span key={r.id} className={`badge${g.phase === 'live' ? ' success' : g.phase === 'upcoming' ? ' primary' : ''}`}>{r.code}</span>)}</div>
          </div>
        ))}
      </div>

      <div className="card stack" style={{ gap: 8 }}>
        <MatrixTable matrix={matrix} uploads={uploads} starts={starts} notGone={new Set(groups.filter((g) => g.phase === 'live' || g.phase === 'upcoming').flatMap((g) => g.routes.map((r) => r.code)))} selIdx={selIdx} onSelect={(i) => setSel(uploads[i].key)} />
      </div>

      <div className="card stack" style={{ gap: 8 }}>
        <div className="card-title" style={{ margin: 0 }}><Icon name="clock" />Feltöltések</div>
        {shown.map((i) => {
          const u = uploads[i], t = diffs[i].totals, m = matrix.totals[i], active = i === selIdx
          return (
            <button key={u.key} type="button" className={`rch-upload${active ? ' on' : ''}`} aria-pressed={active} onClick={() => setSel(u.key)}>
              <div className="small" style={{ fontWeight: 700 }}>{starts[i].known ? `Érvényes: ${dotDate(starts[i].day)}` : i === 0 ? 'Első betöltés' : 'A kezdőnap nincs megadva'}</div>
              <div className="tiny muted">{u.source ?? 'ismeretlen fájl'} · feltöltve {formatDateTime(u.at)}{u.by ? ` · ${data?.names[u.by] ?? '–'}` : ''}</div>
              <div className="tiny">{m.routes} járat · {m.boxes} box{m.km != null ? ` · ${fmtKm(m.km)} km` : ''}</div>
              {i > 0 && <div className="tiny muted">{changeText(t) || 'nincs változás'}</div>}
            </button>
          )
        })}
        {uploads.length > shown.length && <button type="button" className="btn ghost sm" onClick={() => setAllUploads(true)}>Régebbiek ({uploads.length - shown.length})</button>}
        {allUploads && uploads.length > 4 && <button type="button" className="btn ghost sm" onClick={() => setAllUploads(false)}>Kevesebb</button>}
      </div>

      <Details key={uploads[selIdx].key} upload={uploads[selIdx]} prev={selIdx > 0 ? uploads[selIdx - 1] : null} diff={diffs[selIdx]} order={matrix.rows.map((r) => r.code)}
        title={starts[selIdx].known ? `érvényes: ${dotDate(starts[selIdx].day)}` : `feltöltve ${formatDateTime(uploads[selIdx].at)}`} />
    </div>
  )
}

const fmtKm = (k: number) => k.toLocaleString('hu-HU', { maximumFractionDigits: 1 })
const signed = (n: number) => `${n > 0 ? '+' : '−'}${fmtKm(Math.abs(n))}`
const shortDate = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.`
const changeText = (t: UploadDiff['totals']) => [
  t.added ? `${t.added} új box` : null, t.removed ? `${t.removed} lekerült` : null, t.moved ? `${t.moved} másik járatra került` : null,
  t.reordered ? `${t.reordered} sorrend` : null, t.etaChanged ? `${t.etaChanged} időpont` : null,
].filter(Boolean).join(' · ')

// Járat × feltöltés: a bal oszlop (a járat) rögzített, mellette a LEGFRISSEBB feltöltés, a régebbiek jobbra görgethetők
function MatrixTable({ matrix, uploads, starts, notGone, selIdx, onSelect }: { notGone: Set<string>; matrix: RouteMatrix; uploads: Upload[]; starts: { day: string; known: boolean }[]; selIdx: number; onSelect: (i: number) => void }) {
  const [unit, setUnit] = useState<'boxes' | 'km'>('boxes')
  const cols = uploads.map((_, i) => i).reverse()
  const val = (c: MatrixCell) => (unit === 'boxes' ? c.boxes : c.km)
  const max = Math.max(1, ...matrix.rows.flatMap((r) => r.cells.map((c) => (c && c.state !== 'ended' ? val(c) ?? 0 : 0))))
  return (
    <>
      <div className="between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}><Icon name="bar-chart" />Járatonként, feltöltésenként</div>
        <div className="row" style={{ gap: 6 }}>
          {(['boxes', 'km'] as const).map((k) => <button key={k} type="button" className={`chip${unit === k ? ' active' : ''}`} aria-pressed={unit === k} onClick={() => setUnit(k)}>{k === 'boxes' ? 'Box' : 'Km'}</button>)}
        </div>
      </div>
      <div className="rch-scroll">
        <table className="rch-table">
          <thead><tr><th scope="col">Járat</th>{cols.map((i) => (
            <th key={uploads[i].key} scope="col" className={i === selIdx ? 'on' : ''}>
              <button type="button" title={`${uploads[i].source ?? 'ismeretlen fájl'} — részletek lent`} onClick={() => onSelect(i)}>{shortDate(starts[i].day)}{!starts[i].known && i > 0 ? '?' : ''}</button>
            </th>
          ))}</tr></thead>
          <tbody>
            {matrix.rows.map((r) => (
              <tr key={r.code} className={notGone.has(r.code) ? '' : 'past'}>
                <th scope="row">{r.code}</th>
                {cols.map((i) => {
                  const c = r.cells[i]
                  if (!c) return <td key={i} className={i === selIdx ? 'on' : ''} />
                  if (c.state === 'ended') return <td key={i} className={i === selIdx ? 'on' : ''}><span className="tiny muted">megszűnt</span></td>
                  const v = val(c), d = unit === 'boxes' ? c.dBoxes : c.dKm
                  return (
                    <td key={i} className={i === selIdx ? 'on' : ''} title={`${r.code} járat: ${c.boxes} box${c.km != null ? `, ${fmtKm(c.km)} km` : ''}`}>
                      <div className="rch-val"><b>{v == null ? '–' : fmtKm(v)}</b>{c.state === 'new' ? <span>új</span> : d ? <span>{signed(d)}</span> : null}</div>
                      <div className="rch-bar"><i style={{ width: `${((v ?? 0) / max) * 100}%` }} /></div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Össz.</th>{cols.map((i) => { const t = matrix.totals[i]; const v = unit === 'boxes' ? t.boxes : t.km; return <td key={i} className={i === selIdx ? 'on' : ''}><b>{v == null ? '–' : fmtKm(v)}</b><div className="tiny muted">{t.routes} járat</div></td> })}</tr></tfoot>
        </table>
      </div>
      <div className="tiny muted">Bal oldalt a legfrissebb. Az oszlop dátuma az a nap, amelytől a terv érvényes; a dátumra koppintva lent a részletek. {unit === 'km' ? 'A km a tervfájlból jön: raktár, boxok, raktár. Ahol „–” áll, ahhoz a feltöltéshez nem volt km a fájlban.' : 'A szám melletti kis érték az előző feltöltéshez képesti változás.'}{starts.some((s, i) => !s.known && i > 0) ? ' A „?” azt jelzi, hogy a kezdőnap nincs megadva, ezért a feltöltés napja látszik.' : ''}</div>
    </>
  )
}

function Details({ upload, prev, diff, order, title }: { upload: Upload; prev: Upload | null; diff: UploadDiff; order: string[]; title: string }) {
  const rank = new Map(order.map((c, i) => [c, i]))
  const sorted = [...diff.routes].sort((a, b) => (rank.get(a.code) ?? 999) - (rank.get(b.code) ?? 999))
  const same = sorted.filter((r) => r.status === 'same')
  const kmOf = (u: Upload | null, code: string) => { const k = u?.routes.find((v) => v.code === code)?.plan_km; return k != null ? Number(k) : null }
  return (
    <div className="card stack" style={{ gap: 0 }}>
      <div className="card-title" style={{ marginBottom: 2 }}><Icon name="map" />Mi változott</div>
      <div className="tiny muted" style={{ marginBottom: 8 }}>{upload.source ?? 'ismeretlen fájl'}, {title}{prev ? `, az előző tervhez (${prev.source ?? 'ismeretlen fájl'}) képest` : ', első betöltés'}</div>
      {sorted.filter((r) => r.status !== 'same').map((r) => <RouteDetail key={r.code} r={r} upload={upload} first={!prev} km={kmOf(upload, r.code)} prevKm={kmOf(prev, r.code)} />)}
      {same.length > 0 && <div className="small rch-route"><strong>Nem változott:</strong> {same.map((r) => r.code).join(', ')}</div>}
    </div>
  )
}

const flowText = (items: (string | null)[], suffix: string, none: string) => flowCounts(items).map((f) => (f.route ? `${f.route} ${suffix}: ${f.n} box` : `${none}: ${f.n} box`)).join(', ')

function RouteDetail({ r, upload, first, km, prevKm }: { r: UploadDiff['routes'][number]; upload: Upload; first: boolean; km: number | null; prevKm: number | null }) {
  const [open, setOpen] = useState(false)
  const ver = upload.routes.find((v) => v.code === r.code)
  const shift = r.etaShifts.length ? Math.round(r.etaShifts.reduce((n, s) => n + s.minutes, 0) / r.etaShifts.length) : 0
  const facts = r.status === 'removed' ? `${r.prevCount} box volt rajta`
    : [`${r.status === 'changed' && r.prevCount !== r.count ? `${r.prevCount} helyett ` : ''}${r.count} box`,
      km != null ? `${prevKm != null && Math.abs(prevKm - km) >= 0.05 ? `${fmtKm(prevKm)} helyett ` : ''}${fmtKm(km)} km` : null,
      ver?.planned_start ? `${hm(ver.planned_start)}–${ver.planned_end ? hm(ver.planned_end) : '?'}` : null].filter(Boolean).join(' · ')
  // egy mondatban a lényeg; a box-kódok a lenyitott részben
  const summary = r.status === 'removed' ? flowText(r.removed.map((x) => x.to), 'járatra', 'lekerült')
    : first ? '' : r.status === 'new' ? flowText(r.added.map((x) => x.from), 'járatról', 'új cím')
      : [r.added.length ? `+${r.added.length} box` : null, r.removed.length ? `−${r.removed.length} box` : null, r.reordered ? `${r.reordered} sorrend` : null, r.etaShifts.length ? `${r.etaShifts.length} időpont` : null, r.startFrom !== r.startTo ? `indulás ${hm(r.startFrom)} helyett ${hm(r.startTo)}` : null].filter(Boolean).join(' · ')
  return (
    <div className="rch-route">
      <button type="button" className="rch-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="rch-code">{r.code}</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <span className="small" style={{ display: 'block' }}>{facts}</span>
          {summary && <span className="tiny muted" style={{ display: 'block' }}>{summary}</span>}
        </span>
        {!first && r.status !== 'changed' && <span className={`badge ${r.status === 'new' ? 'success' : 'danger'}`}>{r.status === 'new' ? 'új járat' : 'megszűnt'}</span>}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} className="muted" />
      </button>
      {open && (
        <div className="stack tiny" style={{ gap: 6, paddingTop: 8 }}>
          {!first && r.added.length > 0 && <div><strong>Felkerült ({r.added.length}):</strong> {r.added.map((a) => (a.from ? `${boxLabel(a.code)} (${a.from})` : boxLabel(a.code))).join(', ')}</div>}
          {r.removed.length > 0 && <div><strong>Lekerült ({r.removed.length}):</strong> {r.removed.map((x) => (x.to ? `${boxLabel(x.code)} (${x.to})` : boxLabel(x.code))).join(', ')}</div>}
          {r.etaShifts.length > 0 && <div><strong>Más érkezési idő ({r.etaShifts.length}, átlag {shift >= 0 ? '+' : '−'}{Math.abs(shift)} perc):</strong> {r.etaShifts.map((s) => `${boxLabel(s.code)} ${hm(s.from)} helyett ${hm(s.to)}`).join(', ')}</div>}
          {ver && <div><strong>Sorrend:</strong><ol className="rch-stops">{ver.stops.map((s, i) => <li key={i}>{boxLabel(s.code ?? s.box_id)}{s.eta ? <span className="muted"> {hm(s.eta)}</span> : null}</li>)}</ol></div>}
        </div>
      )}
    </div>
  )
}
