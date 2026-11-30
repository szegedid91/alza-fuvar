import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import { useAuth } from '../context/AuthContext'
import { useCars } from '../hooks/useCars'
import { SIM_CODES, cleanCode, cleanIccid, cleanManagerFields, iccidTail, managerSees, maskCode, maskSecret, type CarSim, type SimCodeKey } from '../lib/carSims'
import { toast } from '../lib/toast'
import { errMsg } from '../lib/errors'
import ConfirmButton from './ConfirmButton'
import Icon from './Icon'

// Autók SIM-kártyái (telefonszám, kártyaszám, PIN / PIN2 / PUK / PUK2).
// ADMIN: mindent lát és szerkeszt, és kártyánként bejelöli, mely kódokat láthatja a menedzser.
// MENEDZSER: csak azokat a kártyákat és kódokat látja, amiket az admin megosztott — a szerver csak ennyit ad ki neki.
// A kódok alapból takarva vannak, a „Megmutat” gombra látszanak; a készüléken nem tárolódnak (lásd NO_PERSIST).
type Draft = { id: string | null; car_id: string; label: string; phone: string; iccid: string; pin: string; pin2: string; puk: string; puk2: string; kiosk_password: string; manager_fields: SimCodeKey[] }
const emptyDraft = (): Draft => ({ id: null, car_id: '', label: '', phone: '', iccid: '', pin: '', pin2: '', puk: '', puk2: '', kiosk_password: '', manager_fields: [] })

export default function CarSimsCard() {
  const { currentWorkspaceId } = useWorkspace()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const qc = useQueryClient()
  const { data: cars } = useCars()
  const [shown, setShown] = useState<string | null>(null) // melyik kártya kódjai látszanak éppen
  const [draft, setDraft] = useState<Draft | null>(null)

  const { data: sims, isLoading, error } = useQuery({
    queryKey: ['car-sims', currentWorkspaceId, isAdmin],
    enabled: !!currentWorkspaceId && !!profile,
    staleTime: 0, gcTime: 60_000,
    queryFn: async (): Promise<CarSim[]> => {
      if (isAdmin) {
        const { data, error: e } = await supabase.from('car_sims').select('id, car_id, label, phone, iccid, pin, pin2, puk, puk2, kiosk_password, manager_fields, note').eq('workspace_id', currentWorkspaceId!).order('created_at')
        if (e) throw e
        return (data ?? []) as CarSim[]
      }
      const { data, error: e } = await supabase.rpc('car_sims_for_manager', { p_workspace: currentWorkspaceId! })
      if (e) throw e
      return (data ?? []) as CarSim[]
    },
  })
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['car-sims'] })

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      if (!currentWorkspaceId) throw new Error('Nincs kiválasztott munkaterület')
      const values = {
        workspace_id: currentWorkspaceId, car_id: d.car_id || null, label: d.label.trim() || null, phone: d.phone.trim() || null, iccid: cleanIccid(d.iccid),
        pin: cleanCode(d.pin), pin2: cleanCode(d.pin2), puk: cleanCode(d.puk), puk2: cleanCode(d.puk2), manager_fields: cleanManagerFields(d.manager_fields),
        // a kiosk jelszó szabad szöveg (betű, szám, jel) — úgy mentjük, ahogy be van írva, csak a széle szóközei nélkül
        kiosk_password: d.kiosk_password.trim() || null,
      }
      const q = d.id ? supabase.from('car_sims').update(values).eq('id', d.id).select('id') : supabase.from('car_sims').insert(values).select('id')
      const { data, error: e } = await q
      if (e) throw e
      if (!data || data.length === 0) throw new Error('A mentés nem sikerült (nincs jogosultság)')
    },
    onSuccess: () => { setDraft(null); invalidate(); toast.success('SIM-kártya mentve.') },
    onError: (e) => toast.error(errMsg(e, 'A mentés nem sikerült')),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error: e } = await supabase.from('car_sims').delete().eq('id', id); if (e) throw e },
    onSuccess: () => { setDraft(null); invalidate(); toast.success('SIM-kártya törölve.') },
    onError: (e) => toast.error(errMsg(e, 'A törlés nem sikerült')),
  })

  const plateOf = (id: string | null) => (id ? cars?.find((c) => c.id === id)?.plate ?? 'ismeretlen autó' : 'autó nélkül')
  const copy = (text: string, what: string) => { void navigator.clipboard?.writeText(text).then(() => toast.success(`${what} a vágólapon.`), () => undefined) }
  const edit = (s: CarSim) => setDraft({
    id: s.id, car_id: s.car_id ?? '', label: s.label ?? '', phone: s.phone ?? '', iccid: s.iccid ?? '',
    pin: s.pin ?? '', pin2: s.pin2 ?? '', puk: s.puk ?? '', puk2: s.puk2 ?? '', kiosk_password: s.kiosk_password ?? '', manager_fields: cleanManagerFields(s.manager_fields ?? []),
  })

  // a menedzsernek, ha semmit nem osztottak meg vele, a kártya meg sem jelenik
  if (!isAdmin && (sims?.length ?? 0) === 0) return null

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="between">
        <div className="card-title" style={{ margin: 0 }}><Icon name="phone" />SIM-kártyák{sims?.length ? ` (${sims.length})` : ''}</div>
        {isAdmin && !draft && <button type="button" className="btn ghost sm auto" onClick={() => setDraft(emptyDraft())}><Icon name="plus" size={14} />SIM-kártya</button>}
      </div>
      <div className="tiny muted">
        {isAdmin
          ? 'Az autókban lévő SIM-kártyák száma és kódjai. Csak te (admin) látod; kártyánként bejelölheted, mely kódokat lássa a menedzser.'
          : 'Az admin által veled megosztott SIM-kártyák és kódok.'}
      </div>
      {isLoading && <div className="spinner" />}
      {error && <div className="alert error">{errMsg(error, 'A SIM-kártyák nem tölthetők be')}</div>}
      {isAdmin && !isLoading && (sims?.length ?? 0) === 0 && !draft && <div className="tiny muted">Még nincs rögzített SIM-kártya.</div>}

      {(sims ?? []).map((s) => draft?.id === s.id ? null : (
        <div key={s.id} className="stack" style={{ gap: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
          <div className="between" style={{ gap: 8, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800 }}>{plateOf(s.car_id)}{s.label ? <span className="muted" style={{ fontWeight: 500 }}> · {s.label}</span> : null}</div>
              <div className="small" style={{ overflowWrap: 'anywhere' }}>
                {s.phone ? <a href={`tel:${s.phone.replace(/\s/g, '')}`}>{s.phone}</a> : <span className="muted">nincs telefonszám</span>}
                {s.iccid && <span className="muted"> · <span style={{ whiteSpace: 'nowrap' }}>kártya <span className="num">{iccidTail(s.iccid)}</span></span></span>}
              </div>
            </div>
            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
              <button type="button" className="btn ghost sm auto" aria-pressed={shown === s.id} onClick={() => setShown(shown === s.id ? null : s.id)}>
                <Icon name={shown === s.id ? 'eye-off' : 'eye'} size={14} />{shown === s.id ? 'Elrejt' : 'Megmutat'}
              </button>
              {isAdmin && <button type="button" className="btn ghost sm auto" onClick={() => edit(s)}><Icon name="pencil" size={14} /></button>}
            </div>
          </div>
          <div className="grid-2" style={{ gap: 6 }}>
            {SIM_CODES.filter((c) => isAdmin || s.manager_fields.includes(c.key)).map((c) => {
              const v = s[c.key]
              return (
                <button key={c.key} type="button" className="between" disabled={!v || shown !== s.id}
                  title={v && shown === s.id ? 'Koppints a másoláshoz' : undefined}
                  style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg)', color: 'inherit', font: 'inherit', cursor: v && shown === s.id ? 'copy' : 'default' }}
                  onClick={() => v && copy(v, c.label)}>
                  <span className="tiny muted">{c.label}</span>
                  <span className="num" style={{ fontWeight: 700 }}>{shown === s.id ? (v ?? '—') : maskCode(v)}</span>
                </button>
              )
            })}
          </div>
          {/* a telefon kiosk jelszava: CSAK az admin látja (a menedzser a szervertől sem kapja meg) */}
          {isAdmin && (
            <button type="button" className="between" disabled={!s.kiosk_password || shown !== s.id}
              title={s.kiosk_password && shown === s.id ? 'Koppints a másoláshoz' : undefined}
              style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg)', color: 'inherit', font: 'inherit', cursor: s.kiosk_password && shown === s.id ? 'copy' : 'default' }}
              onClick={() => s.kiosk_password && copy(s.kiosk_password, 'Kiosk jelszó')}>
              <span className="tiny muted">Kiosk jelszó · csak admin</span>
              <span style={{ fontWeight: 700, overflowWrap: 'anywhere', textAlign: 'right' }}>{shown === s.id ? (s.kiosk_password ?? '—') : maskSecret(s.kiosk_password)}</span>
            </button>
          )}
          {shown === s.id && s.iccid && <div className="tiny muted">Teljes kártyaszám: <span className="num">{s.iccid}</span></div>}
          {isAdmin && <div className="tiny muted">A menedzser lát: {managerSees(s.manager_fields)}</div>}
        </div>
      ))}

      {isAdmin && draft && (
        <div className="stack" style={{ gap: 8, padding: 10, borderRadius: 10, background: 'var(--primary-ghost)' }}>
          <div className="small" style={{ fontWeight: 700 }}>{draft.id ? 'SIM-kártya szerkesztése' : 'Új SIM-kártya'}</div>
          <div className="grid-2" style={{ gap: 8 }}>
            <div className="field">
              <label>Autó</label>
              <select className="select" value={draft.car_id} onChange={(e) => setDraft({ ...draft, car_id: e.target.value })}>
                <option value="">— nincs autóhoz kötve —</option>
                {(cars ?? []).filter((c) => c.active || c.id === draft.car_id).map((c) => <option key={c.id} value={c.id}>{c.plate}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Megjelölés (pl. szín)</label>
              <input className="input" value={draft.label} placeholder="pl. kékeszöld" onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </div>
            <div className="field">
              <label>Telefonszám</label>
              <input className="input num" inputMode="tel" value={draft.phone} placeholder="+36 30 123 4567" onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            </div>
            <div className="field">
              <label>Kártyaszám (a SIM-en)</label>
              <input className="input num" inputMode="numeric" value={draft.iccid} placeholder="8936…" onChange={(e) => setDraft({ ...draft, iccid: e.target.value })} />
            </div>
            {SIM_CODES.map((c) => (
              <div key={c.key} className="field">
                <label>{c.label}</label>
                <input className="input num" inputMode="numeric" autoComplete="off" value={draft[c.key]} onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value.replace(/\D/g, '').slice(0, 12) })} />
                <label className="row tiny" style={{ gap: 6, cursor: 'pointer', fontWeight: 500 }}>
                  <input type="checkbox" checked={draft.manager_fields.includes(c.key)}
                    onChange={(e) => setDraft({ ...draft, manager_fields: e.target.checked ? cleanManagerFields([...draft.manager_fields, c.key]) : draft.manager_fields.filter((k) => k !== c.key) })} />
                  menedzser láthatja
                </label>
              </div>
            ))}
          </div>
          <div className="field">
            <label>Kiosk jelszó (a telefonhoz) — csak admin látja</label>
            <input className="input" type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={draft.kiosk_password}
              onChange={(e) => setDraft({ ...draft, kiosk_password: e.target.value })} />
            <span className="tiny muted">Ezt a menedzser soha nem látja, és megosztani sem lehet vele.</span>
          </div>
          <div className="tiny muted">A menedzser lát: {managerSees(draft.manager_fields)}</div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={() => setDraft(null)}>Mégse</button>
            <button type="button" className="btn sm" style={{ flex: 2 }} disabled={save.isPending} onClick={() => save.mutate(draft)}><Icon name="check" size={14} />Mentés</button>
          </div>
          {draft.id && (
            <ConfirmButton className="btn ghost sm" confirmLabel="Biztos? Törlés" onConfirm={() => remove.mutate(draft.id!)}>
              <Icon name="trash" size={14} />SIM-kártya törlése
            </ConfirmButton>
          )}
        </div>
      )}
    </div>
  )
}
