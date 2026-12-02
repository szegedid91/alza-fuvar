import { useWorkspace } from '../context/WorkspaceContext'
import { InspectionToggleCard, GeofenceCard, TemplatesCard } from './Dashboard'

// Beállítások: ami ritkán változik (körbefotózás, telephely, hiba-sablonok) — az Áttekintésről ide költözött,
// hogy ott csak az látsszon, ami éppen történik
export default function Settings() {
  const { currentWorkspace } = useWorkspace()
  return (
    <div className="stack">
      <h2>Beállítások — {currentWorkspace?.name}</h2>
      <InspectionToggleCard />
      <GeofenceCard />
      <TemplatesCard />
    </div>
  )
}
