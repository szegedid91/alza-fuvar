import { useAuth } from '../context/AuthContext'
import { useHomeCounts } from '../hooks/useHomeCounts'
import { HUB_GROUPS, managerHubItems } from '../lib/managerHub'
import HubTiles from '../components/HubTiles'

// „Több”: minden vezetői oldal egy helyen, csoportonként (az alsó menü utolsó pontja)
export default function More() {
  const { profile } = useAuth()
  const { data: counts } = useHomeCounts(true)
  const items = managerHubItems(profile?.role === 'admin', counts)
  return (
    <div className="stack">
      <h2>Több</h2>
      {HUB_GROUPS.map((g) => (
        <div key={g} className="hub-group">
          <div className="card-title">{g}</div>
          <HubTiles items={items.filter((i) => i.group === g)} />
        </div>
      ))}
    </div>
  )
}
