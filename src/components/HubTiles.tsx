import { Link } from 'react-router'
import Icon from './Icon'
import type { HubItem } from '../lib/managerHub'

// Csempe-rács (a vezető kezdőlapján és a „Több” oldalon)
export default function HubTiles({ items }: { items: HubItem[] }) {
  return (
    <div className="hub">
      {items.map((i) => (
        <Link key={i.to} to={i.to}>
          <Icon name={i.icon} />
          <div style={{ minWidth: 0 }}>
            <div className="name">{i.title}</div>
            <div className="tiny muted">{i.desc}</div>
          </div>
          {!!i.badge && <span className="badge warning hub-badge">{i.badge}</span>}
        </Link>
      ))}
    </div>
  )
}
