import { Suspense, lazy } from 'react'
import { lazyRetry } from './lib/lazyRetry'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router'
import { useAuth } from './context/AuthContext'
import InvitePage from './pages/Invite'
import { isCrewRole } from './lib/labels'
import Login from './pages/Login'
import Pending from './pages/Pending'
import AppShell from './components/AppShell'
import Home from './pages/Home'
import ProfilePage from './pages/Profile'
import ResetPassword from './pages/ResetPassword'
import { RECOVERY_PATH } from './lib/recovery'
import Skeleton from './components/Skeleton'
import { TEST_MODE } from './lib/testMode'
// Gépi tesztmód panelje: csak a fejlesztői szerveren töltődik be — az éles csomagba bele sem kerül
const TestModePanel = import.meta.env.DEV ? lazy(() => import('./components/TestModePanel')) : null

// Útvonalankénti kódfelbontás: minden oldal külön darabban töltődik, csak
// akkor, amikor először megnyitják. A sofőr így nem hordja magával a
// beosztás-szerkesztőt/bért/statisztikát, a vezető pedig a QR-olvasót.
// A service worker a darabokat is előre cache-eli, így offline is működnek.
const Scan = lazyRetry(() => import('./pages/Scan'), 'Scan')
const Inspection = lazyRetry(() => import('./pages/Inspection'), 'Inspection')
const Fuel = lazyRetry(() => import('./pages/Fuel'), 'Fuel')
const Incident = lazyRetry(() => import('./pages/Incident'), 'Incident')
const Cleaning = lazyRetry(() => import('./pages/Cleaning'), 'Cleaning')
const MySchedule = lazyRetry(() => import('./pages/MySchedule'), 'MySchedule')
const CarIssues = lazyRetry(() => import('./pages/CarIssues'), 'CarIssues')
const Dashboard = lazyRetry(() => import('./pages/Dashboard'), 'Dashboard')
const Reports = lazyRetry(() => import('./pages/Reports'), 'Reports')
const FleetMap = lazyRetry(() => import('./pages/FleetMap'), 'FleetMap')
const Approvals = lazyRetry(() => import('./pages/Approvals'), 'Approvals')
const Members = lazyRetry(() => import('./pages/Members'), 'Members')
const More = lazyRetry(() => import('./pages/More'), 'More')
const Settings = lazyRetry(() => import('./pages/Settings'), 'Settings')
const Cars = lazyRetry(() => import('./pages/Cars'), 'Cars')
const ShiftEditor = lazyRetry(() => import('./pages/ShiftEditor'), 'ShiftEditor')
const Adjustments = lazyRetry(() => import('./pages/Adjustments'), 'Adjustments')
const Evidence = lazyRetry(() => import('./pages/Evidence'), 'Evidence')
const Payroll = lazyRetry(() => import('./pages/Payroll'), 'Payroll')
const Statistics = lazyRetry(() => import('./pages/Statistics'), 'Statistics')
const PhotoReview = lazyRetry(() => import('./pages/PhotoReview'), 'PhotoReview')
const History = lazyRetry(() => import('./pages/History'), 'History')
const AuditLog = lazyRetry(() => import('./pages/AuditLog'), 'AuditLog')
const RouteChanges = lazyRetry(() => import('./pages/RouteChanges'), 'RouteChanges')
const BoxSheet = lazyRetry(() => import('./pages/BoxSheet'), 'BoxSheet')
const BoxSheets = lazyRetry(() => import('./pages/BoxSheets'), 'BoxSheets')
const RoutesPage = lazyRetry(() => import('./pages/Routes'), 'Routes')
const LiveView = lazyRetry(() => import('./pages/LiveView'), 'LiveView')
const Boxes = lazyRetry(() => import('./pages/Boxes'), 'Boxes')
const People = lazyRetry(() => import('./pages/People'), 'People')

function FullScreenSpinner() {
  return <div className="center-screen"><div className="spinner" /></div>
}

function PageSpinner() {
  return <div className="stack"><Skeleton rows={2} /><Skeleton rows={4} /></div>
}

// A profil nem töltődött be (pl. gyenge hálózat) — újrapróbálás örök spinner helyett.
function ProfileRetry() {
  const { refreshProfile, signOut } = useAuth()
  return (
    <div className="center-screen">
      <div className="card stack" style={{ maxWidth: 340 }}>
        <div className="card-title">Nem sikerült betölteni a profilod</div>
        <p className="small muted">Ellenőrizd a kapcsolatot, majd próbáld újra.</p>
        <button className="btn" onClick={() => void refreshProfile()}>Újrapróbálás</button>
        <button className="btn ghost sm" onClick={() => void signOut()}>Kijelentkezés</button>
      </div>
    </div>
  )
}

export default function App() {
  const { session, profile, loading, recovery, endRecovery } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // Meghívó-oldal: bejelentkezés NÉLKÜL is elérhető (a token a jogosultság)
  // SEC-24: az új linkek a tokent a hash-ben hozzák (/meghivo#uuid), a régi /meghivo/uuid alak is él
  const inviteMatch = pathname.match(/^\/meghivo\/([0-9a-f-]{36})$/i)
    ?? (pathname === '/meghivo' ? window.location.hash.match(/^#([0-9a-f-]{36})$/i) : null)
  if (inviteMatch) return <InvitePage token={inviteMatch[1]} />

  if (loading) return <FullScreenSpinner />

  // Emailes jelszó-visszaállítás: minden más elé vág (a link "recovery"
  // munkamenettel léptet be — az appot csak az új jelszó után mutatjuk).
  // A kilépés router-navigációval megy: a puszta history.replaceState-ről a
  // react-router nem értesül, és a képernyő beragadna.
  if (recovery || pathname === RECOVERY_PATH) {
    return <ResetPassword onDone={() => { endRecovery(); navigate('/', { replace: true }) }} />
  }
  if (!session) return <Login />
  if (!profile) return <ProfileRetry />
  if (profile.status !== 'active' || !profile.role) return <Pending />

  const role = profile.role
  const isCrew = isCrewRole(role)
  const isManagerOrAdmin = role === 'manager' || role === 'admin'
  const isAdmin = role === 'admin'

  return (
    <AppShell>
      {import.meta.env.DEV && TEST_MODE && TestModePanel && <Suspense fallback={null}><TestModePanel /></Suspense>}
      <Suspense fallback={<PageSpinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/profil" element={<ProfilePage />} />

          {/* Crew */}
          {isCrew && <Route path="/beolvasas" element={<Scan />} />}
          {isCrew && <Route path="/ellenorzes" element={<Inspection />} />}
          {isCrew && <Route path="/tankolas" element={<Fuel />} />}
          {isCrew && <Route path="/esemeny" element={<Incident />} />}
          {isCrew && <Route path="/takaritas" element={<Cleaning />} />}
          {isCrew && <Route path="/beosztas" element={<MySchedule />} />}
          {(isCrew || isManagerOrAdmin) && <Route path="/hibak" element={<CarIssues />} />}
          {/* Box-lap: munkatársnak a mai lap, menedzsernek ?sheet=id szerkesztés */}
          {(isCrew || isManagerOrAdmin) && <Route path="/box-lap" element={<BoxSheet />} />}
          <Route path="/boxok" element={<Boxes />} />

          {/* Manager / admin */}
          {isManagerOrAdmin && <Route path="/attekintes" element={<Dashboard />} />}
          {isManagerOrAdmin && <Route path="/elo-nezet" element={<LiveView />} />}
          {isManagerOrAdmin && <Route path="/elo-nezet/:id" element={<LiveView />} />}
          {isManagerOrAdmin && <Route path="/riportok" element={<Reports />} />}
          {isManagerOrAdmin && <Route path="/terkep" element={<FleetMap />} />}
          {isManagerOrAdmin && <Route path="/jovahagyas" element={<Approvals />} />}
          {isManagerOrAdmin && <Route path="/tagok" element={<Members />} />}
          {isManagerOrAdmin && <Route path="/tobb" element={<More />} />}
          {isManagerOrAdmin && <Route path="/beallitasok" element={<Settings />} />}
          {isManagerOrAdmin && <Route path="/emberek" element={<People />} />}
          {isManagerOrAdmin && <Route path="/emberek/:id" element={<People />} />}
          {isManagerOrAdmin && <Route path="/autok" element={<Cars />} />}
          {isManagerOrAdmin && <Route path="/beosztas-szerkeszto" element={<ShiftEditor />} />}
          {isManagerOrAdmin && <Route path="/elolegek" element={<Adjustments />} />}
          {isManagerOrAdmin && <Route path="/bizonyitek" element={<Evidence />} />}
          {isAdmin && <Route path="/ber" element={<Payroll />} />}
          {isAdmin && <Route path="/statisztika" element={<Statistics />} />}
          {isManagerOrAdmin && <Route path="/kepek" element={<PhotoReview />} />}
          {isManagerOrAdmin && <Route path="/tortenet" element={<History />} />}
          {isAdmin && <Route path="/naplo" element={<AuditLog />} />}
          {isAdmin && <Route path="/jarat-valtozasok" element={<RouteChanges />} />}
          {isManagerOrAdmin && <Route path="/box-lapok" element={<BoxSheets />} />}
          {isManagerOrAdmin && <Route path="/jaratok" element={<RoutesPage />} />}

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  )
}
