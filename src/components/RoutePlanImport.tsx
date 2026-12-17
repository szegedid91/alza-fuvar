import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useRoutes } from '../hooks/useRoutes'
import { useRouteStops } from '../hooks/useRouteStops'
import { parseRoutePlan, routesMissingFromPlan, type PlanRoute } from '../lib/routePlan'
import { workDayISO } from '../lib/workDay'
import { addDays } from '../lib/calendar'
import { dotDate, routePhase } from '../lib/routeValidity'
import { toast } from '../lib/toast'
import Icon from './Icon'
import { errMsg } from '../lib/errors'
import { Link } from 'react-router'
import { useAuth } from '../context/AuthContext'

type KnownBox = { id: string; code: string | null; lat: number | null; lng: number | null }
// booked: a fájlból kimaradt járatokra a mostani munkanaptól szóló beosztások napja
type Preview = { fileName: string; routes: PlanRoute[]; known: Map<string, KnownBox>; booked: string[] }

// A csütörtöki járatterv (xlsx) betöltése: a járatok boxai és sorrendje a fájl
// szerint frissülnek, megállónként tervezett érkezéssel és határidővel. Az ismeretlen
// boxok bekerülnek a jegyzékbe. A mentesítő járatok érintetlenek maradnak.
export default function RoutePlanImport() {
  const { currentWorkspaceId } = useWorkspace()
  const qc = useQueryClient()
  const { data: routes } = useRoutes()
  const { profile } = useAuth()
  const { data: stopsByRoute } = useRouteStops()
  const fileRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [retire, setRetire] = useState(true)
  // a járat-váltás első napja: ettől élnek az új járatok, az előző nap a régiek utolsó napja
  const [startDay, setStartDay] = useState('')

  async function pick(file: File) {
    setErr(null); setBusy(true)
    try {
      const parsed = await parseRoutePlan(file)
      const codes = [...new Set(parsed.flatMap((r) => r.stops.map((s) => s.code)))]
      const bad = codes.filter((c) => !/^[A-Z0-9]{2,16}$/.test(c))
      if (bad.length) throw new Error(`Érvénytelen box-kód a fájlban: ${bad.slice(0, 5).join(', ')}`)
      // pontos kód, vagy a jegyzék utótagos változata (AB9759 → AB9759B), ha egyetlen ilyen van
      const { data, error } = await supabase.from('alza_boxes').select('id, code, lat, lng').or(codes.map((c) => `code.like."${c}%"`).join(','))
      if (error) throw error
      const known = new Map<string, KnownBox>()
      const rows = (data ?? []).filter((b): b is KnownBox & { code: string } => !!b.code)
      for (const c of codes) {
        const exact = rows.find((b) => b.code.toUpperCase() === c)
        if (exact) { known.set(c, exact); continue }
        const variants = rows.filter((b) => b.code.toUpperCase().startsWith(c))
        if (variants.length === 1) known.set(c, variants[0])
      }
      // a fájlból kimaradt járatok: a váltás napjával megszűnnek
      const { data: all, error: rErr } = await supabase.from('route_names').select('id, code, active, is_relief, valid_from, valid_to').eq('workspace_id', currentWorkspaceId!)
      if (rErr) throw rErr
      const missing = routesMissingFromPlan(all ?? [], parsed, workDayISO())
      let booked: string[] = []
      if (missing.length > 0) {
        const { data: sh, error: sErr } = await supabase.from('shifts').select('work_date').in('route_id', missing.map((r) => r.id)).gte('work_date', workDayISO())
        if (sErr) throw sErr
        booked = (sh ?? []).map((s) => s.work_date)
      }
      setRetire(true)
      const named = file.name.match(/(\d{2})-(\d{2})-(\d{2})/) // „Utod 26-12-04.xlsx”
      setStartDay(named ? `20${named[1]}-${named[2]}-${named[3]}` : '')
      setPreview({ fileName: file.name, routes: parsed, known, booked })
    } catch (e) { setErr(errMsg(e, 'A fájl nem olvasható')) }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  const apply = useMutation({
    mutationFn: async () => {
      if (!preview || !currentWorkspaceId) return
      const ws = currentWorkspaceId
      // LOG-05: a járatlista a mutáción belül FRISSEN a szerverről — a komponens `routes` cache-e
      // egy félbeszakadt/ismételt importnál elavult (a már létrehozott kódot újra insertelné)
      const { data: existing, error: exErr } = await supabase.from('route_names').select('*').eq('workspace_id', ws)
      if (exErr) throw exErr
      const current = [...(existing ?? [])]
      const today = workDayISO()
      const out = retire ? routesMissingFromPlan(current, preview.routes, today) : []
      const isSwitch = out.length > 0 || preview.routes.some((p) => { const r = current.find((x) => x.code.toUpperCase() === p.code); return !r || ['ended', 'off'].includes(routePhase(r, today)) })
      if (isSwitch && !startDay) throw new Error('Add meg, melyik naptól élnek az új járatok.')
      const tooLate = out.filter((r) => r.valid_from && r.valid_from >= startDay)
      if (tooLate.length > 0) throw new Error(`${tooLate.map((r) => r.code).join(', ')} járat csak ${dotDate(tooLate[0].valid_from!)} óta él: a váltás napja legyen későbbi.`)
      let nextOrder = current.reduce((m, r) => Math.max(m, r.sort_order ?? 0), 0) + 1
      // A mentesítő járatok a rendes járatokból ÁTVETT boxokat viszik: ha a heti tervet rájuk töltenénk, ugyanaz a box
      // két járaton szerepelne (két futár menne ugyanoda). Előbb fel kell oszlatni őket.
      const relief = Object.entries(stopsByRoute ?? {}).filter(([, stops]) => stops.some((st) => !!st.moved_from_route_id)).map(([rid]) => current.find((r) => r.id === rid)?.code ?? '?')
      if (relief.length > 0) throw new Error(`Mentesítő járat él (${relief.join(', ')}): előbb oszlasd fel a Járatok oldalon, utána töltsd be a tervet — különben ugyanaz a box két járaton szerepelne.`)
      // a járatonkénti megálló-listák összegyűlnek, és a végén EGY szerver-hívás cseréli le mindet
      const plan: { route_id: string; stops: unknown[]; planned_start: string | null; planned_end: string | null; plan_km: number | null; back_km: number | null }[] = []
      for (const pr of preview.routes) {
        // 1) járat (kód szerint), ha nincs, létrejön
        let route = current.find((r) => r.code.toUpperCase() === pr.code)
        if (!route) {
          const { data, error } = await supabase.from('route_names').insert({ workspace_id: ws, code: pr.code, sort_order: nextOrder++, valid_from: startDay }).select('*').single()
          if (error) throw error
          route = data
          current.push(data)
        }
        // 2) boxok: ismeretlen → új jegyzék-sor a fájl adataival; ismert, koordináta nélkül → koordináta pótlás
        const ids = new Map<string, string>()
        for (const s of pr.stops) {
          const k = preview.known.get(s.code)
          if (k) {
            ids.set(s.code, k.id)
            if ((k.lat == null || k.lng == null) && s.lat != null && s.lng != null) await supabase.from('alza_boxes').update({ lat: s.lat, lng: s.lng }).eq('id', k.id)
          } else {
            const { data, error } = await supabase.from('alza_boxes').insert({ code: s.code, name: s.name, address: s.address, lat: s.lat, lng: s.lng }).select('id').single()
            if (error) throw new Error(`${s.code}: ${error.message}`)
            ids.set(s.code, data.id); preview.known.set(s.code, { id: data.id, code: s.code, lat: s.lat, lng: s.lng })
          }
        }
        plan.push({
          route_id: route.id,
          stops: pr.stops.map((st) => ({ box_id: ids.get(st.code)!, eta: st.eta, etd: st.etd, deadline: st.deadline, dist_km: st.distKm })),
          planned_start: pr.start, planned_end: pr.end, plan_km: pr.distanceKm, back_km: pr.backKm,
        })
      }
      // 3) megállók cseréje a terv szerint — MINDEN járat egy tranzakcióban a szerveren: ha egy járat hibázik,
      //    a többi sem változik (nem marad fél terv, és egy áthelyezett box nem szerepel két járaton)
      const { error: rpcErr } = await supabase.rpc('replace_route_plan' as never, { p_routes: plan, p_source: preview.fileName } as never)
      if (rpcErr) throw rpcErr
      // 4) a tervben szereplő, korábban megszűnt / kivezetett járat a váltás napjától újra él; a kimaradtak utolsó napja
      //    a váltás előtti nap. A járat és a beosztásai megmaradnak (riport, járatszám, előzmény).
      const back = current.filter((r) => ['ended', 'off'].includes(routePhase(r, today)) && preview.routes.some((p) => p.code === r.code.toUpperCase())).map((r) => r.id)
      if (back.length > 0) { const { error } = await supabase.from('route_names').update({ active: true, valid_from: startDay, valid_to: null }).in('id', back); if (error) throw error }
      if (out.length > 0) { const { error } = await supabase.from('route_names').update({ valid_to: addDays(startDay, -1) }).in('id', out.map((r) => r.id)); if (error) throw error }
    },
    onSuccess: () => {
      toast.success('Járatterv betöltve — a járatok a fájl szerint frissültek (ugyanannak a fájlnak az újratöltése a meglévő verziót frissíti).')
      setPreview(null)
      void qc.invalidateQueries({ queryKey: ['route-stops'] }); void qc.invalidateQueries({ queryKey: ['route-names'] })
      void qc.invalidateQueries({ queryKey: ['route-plan-latest'] }); void qc.invalidateQueries({ queryKey: ['route-plan-versions'] })
    },
    onError: (e) => setErr('Nem sikerült betölteni: ' + (errMsg(e, 'ismeretlen hiba'))),
  })

  const missing = preview ? routesMissingFromPlan(routes ?? [], preview.routes, workDayISO()) : []
  const isNewRoute = (code: string) => { const r = (routes ?? []).find((x) => x.code.toUpperCase() === code); return !r || ['ended', 'off'].includes(routePhase(r, workDayISO())) }
  const newCodes = (preview?.routes ?? []).filter((r) => isNewRoute(r.code)).map((r) => r.code)
  const isSwitch = newCodes.length > 0 || missing.length > 0
  const needsDay = newCodes.length > 0 || (retire && missing.length > 0)
  const bookedAfter = startDay ? (preview?.booked ?? []).filter((d) => d >= startDay).length : 0
  // új járatnál: a boxai most melyik járaton vannak (pl. „G: 15, I: 3, új cím: 1”)
  const originOf = (pr: PlanRoute): string => {
    const n = new Map<string, number>()
    for (const s of pr.stops) {
      const id = preview?.known.get(s.code)?.id
      const from = id ? missing.find((r) => (stopsByRoute?.[r.id] ?? []).some((x) => x.box_id === id)) : undefined
      const k = from ? `${from.code} járatról` : 'új cím nektek'
      n.set(k, (n.get(k) ?? 0) + 1)
    }
    return [...n].map(([k, c]) => `${c} box ${k}`).join(', ')
  }

  return (
    <div className="card stack" style={{ gap: 8, padding: 12 }}>
      <div className="between">
        <div className="card-title" style={{ margin: 0 }}><Icon name="upload" />Járatterv betöltése (xlsx)</div>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Olvasás…' : 'Fájl kiválasztása'}</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f) }} />
      </div>
      <div className="tiny muted">Az Alzától kapott heti terv („Utod ÉÉ-HH-NN.xlsx”): a járatok boxai és sorrendje a fájl szerint frissülnek, megállónként a tervezett érkezéssel és a határidővel. A futár a kártyán látja, mikorra kell odaérni; határidő után a leadáskor meg kell adnia a késés okát, amiről a vezetők pusht kapnak. A mentesítő (M) járatok nem változnak.</div>
      {preview && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="small" style={{ fontWeight: 700 }}>{preview.fileName} · {preview.routes.length} járat</div>
          {preview.routes.map((pr) => {
            const existing = (routes ?? []).find((r) => r.code.toUpperCase() === pr.code)
            const cur = existing ? (stopsByRoute?.[existing.id] ?? []) : []
            const curCodes = cur.map((s) => s.box.code?.toUpperCase() ?? '')
            // a jegyzékbeli kód (utótagos változat is) — így az összevetés a tényleges boxra megy
            const planCodes = pr.stops.map((s) => preview.known.get(s.code)?.code?.toUpperCase() ?? s.code)
            const added = planCodes.filter((c) => !curCodes.includes(c))
            const removed = curCodes.filter((c) => c && !planCodes.includes(c))
            const unknown = pr.stops.filter((s) => !preview.known.has(s.code)).map((s) => s.code)
            const same = existing && added.length === 0 && removed.length === 0 && curCodes.join() === planCodes.join()
            return (
              <div key={pr.vehicle} className="stack" style={{ gap: 2, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                <div className="between">
                  <span className="small" style={{ fontWeight: 700 }}>{pr.code} járat <span className="muted" style={{ fontWeight: 500 }}>· {pr.vehicle}</span></span>
                  <span className="tiny muted num">{pr.stops.length} box{pr.start ? ` · ${pr.start}–${pr.end ?? '?'}` : ''}{pr.distanceKm != null ? ` · ${Math.round(pr.distanceKm)} km` : ''}</span>
                </div>
                <div className="tiny muted">
                  {!existing ? `Új járat lesz: ${originOf(pr)}. ` : same ? 'A boxok és a sorrend megegyezik a mostanival — csak az idők frissülnek. ' : `${added.length} új box, ${removed.length} lekerül${added.length === 0 && removed.length === 0 ? ', a sorrend változik' : ''}. `}
                  {pr.stops.filter((s) => { const k = preview.known.get(s.code); return k?.code && k.code.toUpperCase() !== s.code }).map((s) => `${s.code} → ${preview.known.get(s.code)!.code}`).join(', ') || null}
                  {unknown.length > 0 && <span style={{ color: 'var(--warning)' }}> {unknown.length} box még nincs a jegyzékben ({unknown.join(', ')}) — a fájl adataival bekerül.</span>}
                </div>
                {existing && (added.length > 0 || removed.length > 0) && (
                  <div className="tiny">
                    {added.length > 0 && <div><span style={{ color: 'var(--success)' }}>+</span> {added.join(', ')}</div>}
                    {removed.length > 0 && <div><span style={{ color: 'var(--danger)' }}>−</span> {removed.join(', ')}</div>}
                  </div>
                )}
              </div>
            )
          })}
          {isSwitch && (
            <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              <div className="field">
                <label>Váltás napja{newCodes.length > 0 ? ` — ettől élnek az új járatok (${newCodes.join(', ')})` : ''}</label>
                <input className="input" type="date" style={{ maxWidth: 200 }} value={startDay} onChange={(e) => setStartDay(e.target.value)} />
                <div className="tiny muted" style={{ marginTop: 4 }}>A beosztás napja számít: az előző este induló éjszakai kör is ehhez a naphoz tartozik.</div>
              </div>
              {missing.length > 0 && (
                <label className="row small" style={{ gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                  <input type="checkbox" checked={retire} onChange={(e) => setRetire(e.target.checked)} style={{ marginTop: 2 }} />
                  <span><strong>Megszűnnek: {missing.map((r) => r.code).join(', ')}</strong>{startDay ? ` — utolsó nap: ${dotDate(addDays(startDay, -1))}` : ''}<br />
                    <span className="tiny muted">Nincsenek a fájlban. Az utolsó napjukig ugyanúgy beoszthatók, az eddigi körök és riportok megmaradnak.</span></span>
                </label>
              )}
              {retire && bookedAfter > 0 && <div className="alert warn">A váltás napjától még {bookedAfter} beosztás szól a megszűnő járatokra. Ezeket írd át az új járatokra.</div>}
            </div>
          )}
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={() => setPreview(null)}>Mégse</button>
            <button type="button" className="btn sm" style={{ flex: 2 }} disabled={apply.isPending || (needsDay && !startDay)} onClick={() => apply.mutate()}><Icon name="check" size={14} />{apply.isPending ? 'Betöltés…' : needsDay && !startDay ? 'Előbb add meg a váltás napját' : 'Járatok frissítése a terv szerint'}</button>
          </div>
        </div>
      )}
      {err && <div className="alert error">{err}</div>}
      {profile?.role === 'admin' && <Link to="/jarat-valtozasok" className="tiny row" style={{ gap: 4, textDecoration: 'none' }}><Icon name="bar-chart" size={14} />Járat-változások: melyik járat mikor él, és mi változott</Link>}
    </div>
  )
}
