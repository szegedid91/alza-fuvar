import Icon from './Icon'
import type { CrewDayCount } from '../lib/crewDayCounts'

// Fejenkénti napszám-kártya (heti és havi nézetben ugyanaz): Box / XL / betanuló / összes
export default function CrewDaysCard({ title, rows }: { title: string; rows: CrewDayCount[] }) {
  return (
    <div className="card stack">
      <div className="card-title"><Icon name="users" />{title}</div>
      {rows.length === 0 && <div className="tiny muted">Ebben az időszakban még senki nincs beosztva.</div>}
      <div className="tiny muted">Box = AlzaBox-szállító autón, XL = XL-es autón beosztott napok; az összes a különböző napok száma. Bet. = betanulóként beosztott napok (az összesben benne vannak).</div>
      {/* Az elrendezés a KÁRTYA szélességétől függ (index.css, .crew-days), nem az egyes sorok tartalmától — így minden sor
          egyforma: keskenyen (telefon) a jelvények a név alatt, szélesebben a név mellett, nagy képernyőn két oszlopban.
          (Korábban soronként dőlt el: akinek eggyel több jelvénye volt, annál a jelvények a név alá csúsztak.) */}
      <div className="crew-days">
        <div className="crew-days-grid">
          {rows.map((r) => (
            <div key={r.id} className="crew-days-row">
              <span className="small crew-days-name" style={{ fontWeight: r.count > 0 ? 700 : 400, color: r.count === 0 ? 'var(--text-dim)' : undefined }}>{r.name}</span>
              <span className="row" style={{ gap: 4, flexShrink: 0 }}>
                <span className={`badge ${r.box > 0 ? 'warning' : ''}`} title="Box-os napok">Box {r.box}</span>
                <span className={`badge ${r.xl > 0 ? 'success' : ''}`} title="XL-es napok">XL {r.xl}</span>
                {r.trainee > 0 && <span className="badge" title="Betanulóként beosztott napok" style={{ background: 'var(--primary-ghost)', color: 'var(--primary)', borderColor: 'transparent' }}>Bet. {r.trainee}</span>}
                <span className={`badge ${r.count > 0 ? 'primary' : ''}`}>{r.count} nap</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
