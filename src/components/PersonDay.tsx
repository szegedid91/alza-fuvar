import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { signedUrl, isVideoPath } from '../lib/photos'
import { formatDate, formatHuf } from '../lib/labels'
import { itemKindLabel } from '../lib/boxItems'
import { fieldPhotoList, groupFieldPhotos } from '../lib/stopFieldPhotos'
import { STOP_FIELDS } from '../lib/boxSheet'
import { errMsg } from '../lib/errors'
import Icon, { type IconName } from './Icon'
import PhotoThumb from './PhotoThumb'
import { DayTimeline } from './PersonExtras'

const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }) : '')
const VIEW_LABEL: Record<string, string> = { front: 'Elöl', rear: 'Hátul', back: 'Hátul', left: 'Bal oldal', right: 'Jobb oldal', interior: 'Belső', cargo: 'Raktér', dashboard: 'Műszerfal' }

interface Media { path: string; caption: string }

// Teljes méretű kép / videó a lap fölött; koppintásra vagy Esc-re bezárul
function Viewer({ media, onClose }: { media: Media; onClose: () => void }) {
  const { data: url, isLoading } = useQuery({ queryKey: ['signed', media.path, 'full'], staleTime: 50 * 60 * 1000, queryFn: () => signedUrl(media.path) })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={media.caption} onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 400, background: 'rgba(0,0,0,.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 12 }}>
      <div className="between" style={{ width: '100%', maxWidth: 980, color: '#fff', gap: 10 }}>
        <span className="small" style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{media.caption}</span>
        <button type="button" className="btn sm auto" onClick={onClose}><Icon name="x" size={16} />Bezárás</button>
      </div>
      {isLoading && <div className="spinner" />}
      {!isLoading && !url && <div className="alert error">A felvétel már nem érhető el (a megőrzési idő lejárt, vagy még nem töltődött fel).</div>}
      {url && (isVideoPath(media.path)
        ? <video src={url} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '82vh', borderRadius: 10 }} />
        : <img src={url} alt={media.caption} onClick={(e) => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '82vh', objectFit: 'contain', borderRadius: 10 }} />)}
    </div>
  )
}

function Grid({ items, onOpen }: { items: Media[]; onOpen: (m: Media) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8 }}>
      {items.map((m, i) => (
        <button key={`${m.path}|${i}`} type="button" onClick={() => onOpen(m)} title={m.caption} aria-label={`Megnyitás: ${m.caption}`}
          style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'zoom-in', textAlign: 'left', color: 'inherit', font: 'inherit' }}>
          <PhotoThumb path={m.path} alt={m.caption} />
          <span className="tiny muted" style={{ display: 'block', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.caption}</span>
        </button>
      ))}
    </div>
  )
}

function Block({ icon, title, count, children }: { icon: IconName; title: string; count?: number; children: ReactNode }) {
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="between">
        <div className="card-title" style={{ margin: 0 }}><Icon name={icon} />{title}</div>
        {count != null && <span className={`badge ${count > 0 ? 'primary' : ''}`}>{count}</span>}
      </div>
      {children}
    </div>
  )
}

type StopRow = Record<string, unknown> & {
  id: string; seq: number | null; box_code: string | null; box_name: string | null; note: string | null; done_at: string | null; created_at: string
  photos: { id: string; storage_path: string | null; created_at: string }[] | null
  items: { id: string; kind: string; package_code: string | null; note: string | null; return_to_depot: boolean; photos: { id: string; storage_path: string | null }[] | null }[] | null
  // az eltérés-számlálók mellé csatolt képek (pl. egy fotó több túlméretes csomagról)
  field_photos: { id: string; field: string; storage_path: string | null; created_at: string }[] | null
}

// Egy ember egy napja részletesen: idővonal, a Box-lap megállónként a kijelzőfotókkal, külön a visszahozott áru
// felvételei (az „Elszámoltam” jelzés fotói / videói és a visszavitt csomagok képei), és a nap többi fényképe.
export default function PersonDay({ userId, dates }: { userId: string; dates: string[] }) {
  const [date, setDate] = useState(dates[0] ?? '')
  const [open, setOpen] = useState<Media | null>(null)
  // időszak-váltáskor, ha a kiválasztott nap kiesik és még nem választott mást, az új legutóbbi napra áll
  useEffect(() => { if (!date && dates[0]) setDate(dates[0]) }, [dates, date])
  const idx = dates.indexOf(date) // a lista csökkenő: az index−1 a későbbi nap
  const later = idx > 0 ? dates[idx - 1] : idx === -1 ? [...dates].reverse().find((d) => d > date) ?? null : null
  const earlier = idx >= 0 ? dates[idx + 1] ?? null : dates.find((d) => d < date) ?? null

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['person', 'day-detail', userId, date],
    enabled: !!date,
    queryFn: async () => {
      const dayStart = new Date(`${date}T00:00:00`).toISOString()
      const dayEnd = new Date(new Date(`${date}T00:00:00`).getTime() + 86_400_000).toISOString()
      const [sheets, events, insp, clean, fuel, inc, issues, boxIssues] = await Promise.all([
        supabase.from('box_sheets').select('id, status, submitted_at, car:cars(plate), stops:box_sheet_stops(*, photos:box_sheet_stop_photos(id, storage_path, created_at), items:box_stop_items(id, kind, package_code, note, return_to_depot, photos:box_stop_item_photos(id, storage_path)), field_photos:box_stop_field_photos(id, field, storage_path, created_at))')
          .eq('user_id', userId).eq('work_date', date),
        supabase.from('status_events').select('id, kind, at, note, photo_path, photos:status_event_photos(id, storage_path)').eq('user_id', userId).eq('work_date', date).order('at'),
        supabase.from('car_inspections').select('id, created_at, car:cars(plate), photos:car_inspection_photos(view, storage_path)').eq('user_id', userId).eq('work_date', date),
        supabase.from('cleanings').select('id, created_at, car:cars(plate), photos:cleaning_photos(storage_path)').eq('user_id', userId).eq('work_date', date),
        supabase.from('fuel_logs').select('id, created_at, photo_path, amount, liters, car:cars(plate)').eq('user_id', userId).eq('work_date', date),
        supabase.from('incidents').select('id, created_at, photo_path, note, car:cars(plate)').eq('user_id', userId).eq('work_date', date),
        supabase.from('car_issues').select('id, created_at, photo_path, note, car:cars(plate)').eq('user_id', userId).gte('created_at', dayStart).lt('created_at', dayEnd),
        supabase.from('box_issue_reports').select('id, created_at, kind, box_code, note, photos:box_issue_photos(storage_path)').eq('created_by', userId).gte('created_at', dayStart).lt('created_at', dayEnd),
      ])
      for (const q of [sheets, events, insp, clean, fuel, inc, issues, boxIssues]) if (q.error) throw q.error
      return { sheets: sheets.data ?? [], events: events.data ?? [], insp: insp.data ?? [], clean: clean.data ?? [], fuel: fuel.data ?? [], inc: inc.data ?? [], issues: issues.data ?? [], boxIssues: boxIssues.data ?? [] }
    },
  })

  const plate = (x: unknown) => (x as { plate?: string } | null)?.plate ?? '?'
  const stopsOf = (sh: { stops: unknown }) => ((sh.stops ?? []) as StopRow[]).slice().sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.created_at.localeCompare(b.created_at))
  const allStops = (data?.sheets ?? []).flatMap((sh) => stopsOf(sh))
  const num = (st: StopRow, k: string) => Number(st[k] ?? 0)
  const boxLabel = (st: StopRow) => `${st.box_code ? `${st.box_code} · ` : ''}${st.box_name ?? ''}`.trim() || 'ismeretlen box'

  // ---- Visszahozott áru: az elszámolás felvételei + a visszavitt csomagok képei ----
  const settled = (data?.events ?? []).filter((e) => e.kind === 'settled')
  const settleMedia: Media[] = settled.flatMap((e) => [
    ...(e.photo_path ? [{ path: e.photo_path, caption: `Elszámolás ${hhmm(e.at)}` }] : []),
    ...((e.photos ?? []) as { storage_path: string | null }[]).filter((p) => !!p.storage_path).map((p, i) => ({ path: p.storage_path!, caption: `Elszámolás ${hhmm(e.at)} · ${i + 1}.` })),
  ])
  const returnItems = allStops.flatMap((st) => (st.items ?? []).filter((it) => it.return_to_depot).map((it) => ({ st, it })))
  const returnItemMedia: Media[] = returnItems.flatMap(({ st, it }) => (it.photos ?? []).filter((p) => !!p.storage_path).map((p) => ({ path: p.storage_path!, caption: `${itemKindLabel(it.kind)}${it.package_code ? ` ${it.package_code}` : ''} · ${st.box_code ?? ''}` })))
  const returnedCount = allStops.reduce((s, st) => s + num(st, 'returned'), 0)
  const leftOnCar = allStops.reduce((s, st) => s + num(st, 'left_on_car'), 0)

  // ---- A nap többi fényképe, fajtánként ----
  const other: { title: string; icon: IconName; items: Media[] }[] = data ? [
    { title: 'Autó-ellenőrzés', icon: 'camera', items: data.insp.flatMap((i) => ((i.photos ?? []) as { view: string; storage_path: string | null }[]).filter((p) => !!p.storage_path).map((p) => ({ path: p.storage_path!, caption: `${plate(i.car)} · ${VIEW_LABEL[p.view] ?? p.view}` }))) },
    { title: 'Takarítás', icon: 'sparkles', items: data.clean.flatMap((c) => ((c.photos ?? []) as { storage_path: string | null }[]).filter((p) => !!p.storage_path).map((p) => ({ path: p.storage_path!, caption: `${plate(c.car)} · ${hhmm(c.created_at)}` }))) },
    { title: 'Tankolás (blokk)', icon: 'fuel', items: data.fuel.filter((f) => !!f.photo_path).map((f) => ({ path: f.photo_path!, caption: `${plate(f.car)}${f.amount ? ` · ${formatHuf(Number(f.amount))}` : ''}` })) },
    { title: 'Esemény / baleset', icon: 'alert-triangle', items: data.inc.filter((x) => !!x.photo_path).map((x) => ({ path: x.photo_path!, caption: `${plate(x.car)}${x.note ? ` · ${x.note}` : ''}` })) },
    { title: 'Autó-hiba', icon: 'wrench', items: data.issues.filter((x) => !!x.photo_path).map((x) => ({ path: x.photo_path!, caption: `${plate(x.car)}${x.note ? ` · ${x.note}` : ''}` })) },
    { title: 'Box-hiba', icon: 'package', items: data.boxIssues.flatMap((b) => ((b.photos ?? []) as { storage_path: string | null }[]).filter((p) => !!p.storage_path).map((p) => ({ path: p.storage_path!, caption: `${b.box_code ?? ''}${b.note ? ` · ${b.note}` : ''}`.trim() || 'Box-hiba' }))) },
    { title: 'Jelzésekhez csatolt kép', icon: 'message-circle', items: (data.events ?? []).filter((e) => e.kind !== 'settled').flatMap((e) => [
      ...(e.photo_path ? [{ path: e.photo_path, caption: `${hhmm(e.at)}${e.note ? ` · ${e.note}` : ''}` }] : []),
      ...((e.photos ?? []) as { storage_path: string | null }[]).filter((p) => !!p.storage_path).map((p) => ({ path: p.storage_path!, caption: hhmm(e.at) })),
    ]) },
  ].filter((g) => g.items.length > 0) : []
  const stopPhotoCount = allStops.reduce((s, st) => s + (st.photos ?? []).filter((p) => !!p.storage_path).length + (st.field_photos ?? []).filter((p) => !!p.storage_path).length, 0)
  const photoTotal = stopPhotoCount + settleMedia.length + returnItemMedia.length + other.reduce((s, g) => s + g.items.length, 0)
  const FIELDS = STOP_FIELDS

  return (
    <>
      <div className="card stack primary" style={{ gap: 8 }}>
        <div className="card-title" style={{ margin: 0 }}><Icon name="calendar" />Egy nap részletesen</div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="icon-btn" aria-label="Előző nap, amikor dolgozott" disabled={!earlier} onClick={() => earlier && setDate(earlier)}><Icon name="chevron-left" /></button>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Nap kiválasztása" style={{ width: 'auto', flex: '1 1 150px', minWidth: 0 }} />
          <button type="button" className="icon-btn" aria-label="Következő nap, amikor dolgozott" disabled={!later} onClick={() => later && setDate(later)}><Icon name="chevron-right" /></button>
        </div>
        <div className="tiny muted">
          {date ? formatDate(date) : 'Válassz napot.'}{date && !dates.includes(date) ? ' · ezen a napon nem volt beosztva és nem csekkolt be' : ''}
          {data ? ` · ${data.sheets.length} Box-lap · ${allStops.length} megálló · ${photoTotal} felvétel` : ''}.
          {' '}A nyilak a munkanapok között lépnek, a képekre koppintva nagyban nyílnak.
        </div>
      </div>
      {isLoading && date && <div className="card"><div className="tiny muted">Betöltés…</div></div>}
      {isError && <div className="alert error">A nap betöltése nem sikerült: {errMsg(error, 'ismeretlen hiba')}</div>}

      {date && <DayTimeline userId={userId} date={date} />}

      {data && (
        <Block icon="package" title="Box-lap aznap" count={allStops.length}>
          {data.sheets.length === 0 && <div className="tiny muted">Ezen a napon nem töltött ki Box-lapot.</div>}
          {data.sheets.map((sh) => {
            const stops = stopsOf(sh)
            return (
              <div key={sh.id} className="stack" style={{ gap: 6 }}>
                <div className="between" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span className="small"><strong>{plate(sh.car)}</strong> <span className="muted">· {stops.length} megálló · {stops.reduce((s, st) => s + num(st, 'placed'), 0)} behelyezett csomag{sh.submitted_at ? ` · beküldve ${hhmm(sh.submitted_at)}` : ''}</span></span>
                  <Link to={`/box-lap?sheet=${sh.id}`} className="btn ghost sm auto" style={{ textDecoration: 'none' }}><Icon name="pencil" size={14} />A teljes lap megnyitása</Link>
                </div>
                {stops.map((st, i) => {
                  const diffs = FIELDS.filter((f) => f.key !== 'placed' && num(st, f.key) > 0)
                  const photos: Media[] = (st.photos ?? []).filter((p) => !!p.storage_path).map((p, k) => ({ path: p.storage_path!, caption: `${st.box_code ?? 'Box'} · kijelző ${k + 1}. · ${hhmm(p.created_at)}` }))
                  const diffPhotos: Media[] = fieldPhotoList(groupFieldPhotos((st.field_photos ?? []).map((p) => ({ ...p, stop_id: st.id })))[st.id]).map((p) => ({ path: p.path, caption: `${st.box_code ?? 'Box'} · ${p.short}` }))
                  return (
                    <div key={st.id} className="stack" style={{ gap: 6, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                      <div className="between" style={{ gap: 8, alignItems: 'flex-start' }}>
                        <span className="small" style={{ minWidth: 0, overflowWrap: 'anywhere' }}><span className="badge primary num" style={{ marginRight: 6 }}>{i + 1}</span><strong>{boxLabel(st)}</strong></span>
                        <span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>{hhmm(st.done_at ?? st.created_at)}</span>
                      </div>
                      <div className="row tiny" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <span className="badge success">Behelyezve {num(st, 'placed')}</span>
                        {diffs.map((f) => <span key={f.key} className="badge warning">{f.short} {num(st, f.key)}</span>)}
                        {num(st, 'damaged') > 0 && <span className="badge warning">Sérült {num(st, 'damaged')}</span>}
                        {photos.length === 0 && <span className="badge danger">nincs kijelzőfotó</span>}
                      </div>
                      {(st.items ?? []).length > 0 && (
                        <div className="tiny">{(st.items ?? []).map((it) => `${itemKindLabel(it.kind)}${it.package_code ? ` ${it.package_code}` : ''}${it.return_to_depot ? ' (visszahozta)' : ''}${it.note ? ` — ${it.note}` : ''}`).join(' · ')}</div>
                      )}
                      {st.note && <div className="tiny muted" style={{ overflowWrap: 'anywhere' }}>Megjegyzés: {st.note}</div>}
                      {photos.length > 0 && <Grid items={photos} onOpen={setOpen} />}
                      {diffPhotos.length > 0 && (
                        <>
                          <div className="tiny" style={{ fontWeight: 700 }}>Eltérés-fotók</div>
                          <Grid items={diffPhotos} onOpen={setOpen} />
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </Block>
      )}

      {data && (
        <Block icon="archive" title="Visszahozott áru" count={settleMedia.length + returnItemMedia.length}>
          <div className="grid-2 pay-grid small">
            <div className="between"><span className="muted">Visszáru a boxokból</span><span>{returnedCount} db</span></div>
            <div className="between"><span className="muted">Autón maradt csomag</span><span style={{ color: leftOnCar ? 'var(--danger)' : undefined }}>{leftOnCar} db</span></div>
            <div className="between"><span className="muted">Visszahozott csomag (tételesen)</span><span>{returnItems.length} db</span></div>
            <div className="between"><span className="muted">Elszámolás a raktárban</span><span>{settled.length ? settled.map((e) => hhmm(e.at)).join(', ') : 'nem volt'}</span></div>
          </div>
          {returnItems.length > 0 && (
            <div className="tiny">{returnItems.map(({ st, it }) => `${itemKindLabel(it.kind)}${it.package_code ? ` ${it.package_code}` : ''} (${st.box_code ?? 'box'})${it.note ? ` — ${it.note}` : ''}`).join(' · ')}</div>
          )}
          <div className="small" style={{ fontWeight: 700 }}>Az elszámolás felvételei</div>
          {settleMedia.length > 0 ? <Grid items={settleMedia} onOpen={setOpen} /> : <div className="tiny muted">{settled.length ? 'Az elszámoláshoz nem tartozik felvétel.' : 'Aznap nem volt elszámolás, így visszáru-felvétel sincs.'}</div>}
          {returnItemMedia.length > 0 && <>
            <div className="small" style={{ fontWeight: 700 }}>A visszahozott csomagok képei</div>
            <Grid items={returnItemMedia} onOpen={setOpen} />
          </>}
        </Block>
      )}

      {data && (
        <Block icon="image" title="A nap többi fényképe" count={other.reduce((s, g) => s + g.items.length, 0)}>
          {other.length === 0 && <div className="tiny muted">Ezen a napon nincs más feltöltött fénykép (ellenőrzés, takarítás, tankolás, esemény, hiba).</div>}
          {other.map((g) => (
            <div key={g.title} className="stack" style={{ gap: 6 }}>
              <div className="small row" style={{ gap: 6, fontWeight: 700 }}><Icon name={g.icon} size={14} />{g.title} <span className="muted" style={{ fontWeight: 400 }}>· {g.items.length}</span></div>
              <Grid items={g.items} onOpen={setOpen} />
            </div>
          ))}
        </Block>
      )}
      {open && <Viewer media={open} onClose={() => setOpen(null)} />}
    </>
  )
}
