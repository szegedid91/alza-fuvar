import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import Icon, { type IconName } from './Icon'
import { useAuth } from '../context/AuthContext'
import WorkspaceSwitcher from './WorkspaceSwitcher'
import { useOutboxStatus } from '../hooks/useOutbox'
import { isCrewRole } from '../lib/labels'
import { useInspectionZone } from '../hooks/useInspectionZone'
import { listFailed, retryFailed, discardFailed, flushOutbox, type OutboxRecord } from '../lib/outbox'
import { queryClient } from '../lib/queryClient'
import ConfirmButton from './ConfirmButton'
import { pushSupported, isPushSubscribed, subscribePush } from '../lib/push'
import OfflineHint from './OfflineHint'
import HelpShareBanner from './HelpShareBanner'
import SetOffAlarmOverlay from './SetOffAlarmOverlay'
import PhotoHelpBanner from './PhotoHelpBanner'
import { errMsg } from '../lib/errors'
import { useToday } from '../hooks/useToday'
import { inspectionPending } from '../lib/inspectionRule'
import { useTodayStatusEvents } from '../lib/statusEvents'
import { APP_SHORT } from '../lib/brand'

interface NavItem { to: string; icon: IconName; label: string; end?: boolean }

// A fejléc a belső oldalakon az oldal címét mutatja (a tartalom első h2-je
// a CSS-ben rejtve) — görgetés közben is látszik, hol vagy.
const ROUTE_TITLES: Record<string, string> = {
  '/profil': 'Profil', '/elo-nezet': 'Élő nézet', '/beolvasas': 'Becsekkolás', '/ellenorzes': 'Autó-ellenőrzés', '/tankolas': 'Tankolás',
  '/esemeny': 'Esemény / baleset', '/takaritas': 'Takarítás', '/beosztas': 'Beosztásom', '/hibak': 'Autó-hibák',
  '/attekintes': 'Áttekintés', '/riportok': 'Riportok', '/terkep': 'Térkép', '/jovahagyas': 'Jóváhagyás',
  '/tagok': 'Tagok', '/emberek': 'Adatlapok', '/autok': 'Autók', '/beosztas-szerkeszto': 'Beosztás',
  '/elolegek': 'Előleg / levonás', '/bizonyitek': 'Bizonyíték-fotók', '/ber': 'Bér / kimutatás',
  '/statisztika': 'Statisztika', '/kepek': 'Képek', '/tortenet': 'Előzmények', '/naplo': 'Napló', '/jarat-valtozasok': 'Járat-változások',
  '/box-lap': 'Box-lap', '/box-lapok': 'Box-lapok', '/boxok': 'AlzaBox kereső', '/jaratok': 'Járatok',
  '/tobb': 'Több', '/beallitasok': 'Beállítások',
}

// Lehúzásra frissítés (pull-to-refresh): a lap tetején lefelé húzva minden
// aktív lekérdezés újratöltődik + az offline sor is szinkronizál.
function PullToRefresh() {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const pullRef = useRef(0)
  const refreshingRef = useRef(false)

  useEffect(() => {
    let startY = 0
    let startX = 0
    let tracking = false
    let pulling = false

    const setP = (v: number) => { pullRef.current = v; setPull(v) }

    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current || window.scrollY > 2) return
      startY = e.touches[0].clientY
      startX = e.touches[0].clientX
      tracking = true
      pulling = false
    }
    const onMove = (e: TouchEvent) => {
      if (!tracking || refreshingRef.current) return
      const dy = e.touches[0].clientY - startY
      const dx = e.touches[0].clientX - startX
      if (!pulling) {
        // csak felülről induló, dominánsan lefelé húzás számít
        if (window.scrollY > 2 || dy < -6 || Math.abs(dx) > 30) { tracking = false; return }
        if (dy > 14 && dy > Math.abs(dx)) pulling = true
        else return
      }
      if (e.cancelable) e.preventDefault()
      setP(Math.max(0, Math.min(110, (dy - 14) * 0.45)))
    }
    const onEnd = () => {
      if (!tracking) return
      tracking = false
      if (!pulling) return
      pulling = false
      if (pullRef.current >= 55) {
        refreshingRef.current = true
        setRefreshing(true)
        setP(55)
        void (async () => {
          try {
            void flushOutbox()
            // App-frissítés ellenőrzése is: ha új verzió van, a service worker
            // automatikusan aktiválja és újratölti az oldalt
            if ('serviceWorker' in navigator) {
              void navigator.serviceWorker.getRegistrations()
                .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => undefined))))
                .catch(() => undefined)
            }
            await queryClient.refetchQueries({ type: 'active' })
          } finally {
            refreshingRef.current = false
            setRefreshing(false)
            setP(0)
          }
        })()
      } else {
        setP(0)
      }
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', onEnd)
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  if (pull <= 0 && !refreshing) return null
  const shown = refreshing ? 55 : pull
  const ready = shown >= 55
  return (
    <div
      style={{
        position: 'fixed', left: 0, right: 0, zIndex: 60, pointerEvents: 'none',
        top: `calc(${Math.min(shown, 96) - 46}px + env(safe-area-inset-top))`,
        display: 'flex', justifyContent: 'center',
        transition: refreshing ? 'top .15s ease' : undefined,
      }}
    >
      <div
        style={{
          width: 40, height: 40, borderRadius: '50%',
          background: 'var(--bg-elev-2)', border: '1px solid var(--border)',
          boxShadow: 'var(--shadow)', display: 'grid', placeItems: 'center',
        }}
      >
        {refreshing
          ? <div className="spinner" style={{ width: 20, height: 20, borderWidth: 2 }} />
          : (
            <span
              style={{
                fontSize: 18, display: 'inline-block', color: ready ? 'var(--primary)' : 'var(--text-dim)',
                transform: `rotate(${Math.min(shown / 55, 1) * 180}deg)`, transition: 'transform .1s',
              }}
            >
              ↓
            </span>
          )}
      </div>
    </div>
  )
}

// Belépés után automatikusan felajánljuk az értesítések bekapcsolását.
// Ha az engedély már megvan, csendben pótoljuk a feliratkozást; ha még nincs,
// bannert mutatunk (a böngésző csak felhasználói kattintásra engedi a kérdést).
function PushPrompt() {
  const { profile } = useAuth()
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!profile || profile.status !== 'active') return
    if (!pushSupported()) return
    if (sessionStorage.getItem('alza-push-prompt-dismissed')) return
    let cancelled = false
    void (async () => {
      if (await isPushSubscribed()) {
        // a böngésző feliratkozása megvan — a szerveren a mostani felhasználóhoz kötjük (eszközváltásnál az előzőé maradt)
        try { await subscribePush(profile.id) } catch { /* offline: a következő indításnál */ }
        return
      }
      if (Notification.permission === 'denied') return
      if (Notification.permission === 'granted') {
        try { await subscribePush(profile.id) } catch { if (!cancelled) setShow(true) }
        return
      }
      if (!cancelled) setShow(true)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.status])

  if (!show) return null

  const enable = async () => {
    if (!profile) return
    setBusy(true)
    setErr(null)
    try {
      await subscribePush(profile.id)
      setShow(false)
    } catch (e) {
      setErr(errMsg(e, 'Nem sikerült bekapcsolni az értesítéseket'))
    } finally {
      setBusy(false)
    }
  }
  const later = () => {
    sessionStorage.setItem('alza-push-prompt-dismissed', '1')
    setShow(false)
  }

  return (
    <div
      style={{
        position: 'fixed', left: 12, right: 12, zIndex: 80,
        bottom: 'calc(72px + env(safe-area-inset-bottom))',
        display: 'flex', justifyContent: 'center', pointerEvents: 'none',
      }}
    >
      <div
        className="card stack"
        style={{ maxWidth: 440, width: '100%', gap: 8, pointerEvents: 'auto', boxShadow: 'var(--shadow)' }}
      >
        <div className="row" style={{ fontWeight: 700, gap: 8 }}><Icon name="bell" />Értesítések bekapcsolása</div>
        <div className="small muted">
          Kapj azonnali értesítést a beosztásról, cserekérésekről és jóváhagyásokról.
        </div>
        {err && <div className="tiny" style={{ color: 'var(--danger)' }}>{err}</div>}
        <div className="btn-grid">
          <button className="btn sm" disabled={busy} onClick={() => void enable()}>
            {busy ? 'Bekapcsolás…' : 'Bekapcsolom'}
          </button>
          <button className="btn ghost sm" disabled={busy} onClick={later}>Most nem</button>
        </div>
      </div>
    </div>
  )
}

// Ezek az oldalak nagy képernyőn a teljes szélességet használják
const WIDE_ROUTES = ['/jarat-valtozasok', '/beosztas-szerkeszto', '/terkep', '/attekintes', '/riportok', '/ber', '/kepek', '/naplo', '/tortenet']

// A becsekkolás körüli 20 m-es kör figyelése (hiányzó autó-ellenőrzés esetén
// a szerver küld értesítést a páros MINDKÉT tagjának, amíg valaki el nem végzi)
function InspectionZoneWatcher() {
  useInspectionZone()
  return null
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const role = profile?.role
  const isCrew = isCrewRole(role)
  const isManagerOrAdmin = role === 'manager' || role === 'admin'
  const pageTitle = ROUTE_TITLES[pathname] ?? (pathname.startsWith('/emberek/') ? 'Adatlap' : undefined)

  // Ellenőrzés-zár: becsekkolás után, amíg nincs 5 fotó vagy vezetői engedély, csak néhány oldal érhető el
  const { data: today } = useToday()
  const inspectionLocked = isCrew && inspectionPending(today)
  const showStatus = isCrew && !!today?.checkin && !today.checkin.checked_out_at
  // Új verzió: SOHA nem töltünk újra magunktól (a futár elveszítené, hol tart) — az
  // „Új verzió elérhető” sávra koppintva frissül, vagy a Profilban kézzel
  const LOCK_ALLOWED = ['/', '/ellenorzes', '/beosztas', '/hibak', '/profil']
  // A QR-beolvasás (becsekkolás) csak az „Elindultam” jelzés után érhető el —
  // addig az alsó menüben sincs, és a /beolvasas a kezdőlapra visz
  const { data: setOffAt } = useTodayStatusEvents((rows) => rows.find((r) => r.kind === 'set_off')?.at ?? null)
  const scanLocked = isCrew && !!today && !today.checkin && setOffAt !== undefined && !setOffAt
  useEffect(() => {
    if (inspectionLocked && !LOCK_ALLOWED.includes(pathname)) navigate('/ellenorzes', { replace: true })
    else if (scanLocked && pathname === '/beolvasas') navigate('/', { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectionLocked, scanLocked, pathname])

  const nav: NavItem[] = [{ to: '/', icon: 'home', label: 'Kezdőlap', end: true }]
  if (isCrew) {
    // A munkatárs napi útja: beolvasás → (autó-hiba, ha van) → (este) beosztás.
    // A fuvartervet külön alkalmazás kezeli. A Profil a kezdőlap fejlécéből
    // érhető el — az alsó menüben a Beosztás értékesebb.
    if (!inspectionLocked && !scanLocked) nav.push({ to: '/beolvasas', icon: 'qr-code', label: 'Beolvasás' })
    nav.push({ to: '/hibak', icon: 'wrench', label: 'Autó-hiba' })
    nav.push({ to: '/beosztas', icon: 'calendar', label: 'Beosztás' })
  }
  if (isManagerOrAdmin) {
    // A szabad regisztráció ki van kapcsolva (csak meghívóval lehet belépni), a Jóváhagyás helyén a legtöbbet használt oldal áll;
    // ha mégis van jóváhagyásra váró fiók, a kezdőlapon megjelenik a csempéje, a Tagok oldalon pedig figyelmeztet
    // A vezető napi útja: mi történik most (Élő) → beosztás → előleg; minden más a „Több” alatt.
    // (A Profil a fejlécből és a Több oldalról is elérhető, a Tagok a Több alól.)
    nav.push({ to: '/attekintes', icon: 'circle-dot', label: 'Élő' })
    nav.push({ to: '/beosztas-szerkeszto', icon: 'calendar', label: 'Beosztás' })
    nav.push({ to: '/elolegek', icon: 'wallet', label: 'Előleg' })
    nav.push({ to: '/tobb', icon: 'grip', label: 'Több' })
  }

  return (
    <div className="app">
      <PullToRefresh />
      <PushPrompt />
      <HelpShareBanner />
      {isManagerOrAdmin && <PhotoHelpBanner />}
      {isManagerOrAdmin && <SetOffAlarmOverlay />}
      {isCrew && <InspectionZoneWatcher />}
      <header className="topbar">
        {pageTitle ? (
          <>
            <button type="button" className="back" aria-label="Vissza a kezdőlapra" onClick={() => navigate('/')}>
              <Icon name="arrow-left" size={22} />
            </button>
            <span className="page-title">{pageTitle}</span>
          </>
        ) : (
          <div className="brand">
            <img src="/pwa-192.png" alt="" />
            {/* Becsekkolva a márkanév helyett a mai állapot ikonjai kapnak helyet, hogy a név kiférjen */}
            {!showStatus && <span>{APP_SHORT}</span>}
          </div>
        )}
        <div className="spacer" />
        <SyncBadge />
        {/* Mai állapot kis ikonokkal: becsekkolt autó, ellenőrzés kész (vagy engedély) */}
        {showStatus && today?.checkin && (
          <span className="row tiny muted" style={{ gap: 8, alignItems: 'center', flexShrink: 0 }}>
            <span className="row" style={{ gap: 3 }} title={`Becsekkolva: ${today.car?.plate ?? ''}`}>
              <Icon name="qr-code" size={14} style={{ color: 'var(--success)' }} /><span className="num">{today.car?.plate ?? ''}</span>
            </span>
            {(today.inspectionDone || today.checkin.inspection_waived_at) && (
              <span className="row" style={{ gap: 1 }} title={today.inspectionDone ? 'Autó-ellenőrzés kész' : 'Vezetői engedéllyel fotó nélkül'}>
                <Icon name={today.inspectionDone ? 'camera' : 'shield-check'} size={14} style={{ color: 'var(--success)' }} /><Icon name="check" size={11} style={{ color: 'var(--success)' }} />
              </span>
            )}
          </span>
        )}
        {/* Ki van bejelentkezve — koppintásra a Profil */}
        <NavLink to="/profil" aria-label="Profil megnyitása" style={{ display: 'flex', alignItems: 'center', gap: 6, textDecoration: 'none', color: 'inherit', fontSize: 13, fontWeight: 700, maxWidth: '42vw', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 6px', borderRadius: 999 }}>
          <Icon name="user" size={16} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{profile?.full_name || profile?.email || ''}</span>
        </NavLink>
        <WorkspaceSwitcher />
      </header>

      <main className={`content${WIDE_ROUTES.includes(pathname) ? ' wide' : ''}`}>
        <OfflineHint />
        {children}
      </main>

      <nav className="bottom-nav">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <span className="ico"><Icon name={n.icon} /></span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function SyncBadge() {
  const { count, failed, online } = useOutboxStatus()
  const [open, setOpen] = useState(false)
  if (failed > 0) {
    return (
      <>
        <button
          className="sync-badge queued"
          style={{ color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer', font: 'inherit' }}
          title="Szinkronizálási hiba — koppints a részletekért"
          onClick={() => setOpen(true)}
        >
          <span className="dot" />{failed} hiba
        </button>
        {open && <FailedPanel onClose={() => setOpen(false)} />}
      </>
    )
  }
  if (!online) return <span className="sync-badge offline"><span className="dot" />Offline</span>
  if (count > 0) return <span className="sync-badge queued"><span className="dot" />{count} vár</span>
  return null
}

// Parkolt (többször hibázott) tételek kezelése: újrapróbálás vagy eldobás
function FailedPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<OutboxRecord[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  const load = async () => setItems(await listFailed())
  useEffect(() => { void load() }, [])

  const act = async (id: string, fn: (id: string) => Promise<void>) => {
    setBusy(id)
    try { await fn(id); await load() } finally { setBusy(null) }
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 100,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
      onClick={onClose}
    >
      <div className="card stack" style={{ maxWidth: 460, width: '100%', maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="between">
          <div className="card-title" style={{ margin: 0 }}><Icon name="alert-triangle" style={{ color: 'var(--warning)' }} />Nem szinkronizált tételek</div>
          <button className="icon-btn" aria-label="Bezárás" onClick={onClose}><Icon name="x" /></button>
        </div>
        {items.length === 0 && <p className="muted small">Nincs több hibás tétel. 🎉</p>}
        {items.map((r) => (
          <div key={r.id} className="stack" style={{ gap: 4, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div className="small" style={{ fontWeight: 700 }}>{r.label}</div>
            <div className="tiny muted">{new Date(r.createdAt).toLocaleString('hu-HU')}</div>
            {r.lastError && <div className="tiny" style={{ color: 'var(--danger)' }}>{r.lastError}</div>}
            <div className="btn-grid">
              <button className="btn sm" disabled={busy === r.id} onClick={() => void act(r.id, retryFailed)}><Icon name="refresh" />Újra</button>
              <ConfirmButton className="btn danger sm" confirmLabel="Végleg eldobom" disabled={busy === r.id} onConfirm={() => void act(r.id, discardFailed)}>
                Eldobás
              </ConfirmButton>
            </div>
          </div>
        ))}
        <p className="tiny muted" style={{ margin: 0 }}>
          Ezek a tételek többszöri próbálkozás után sem mentek fel. Az „Újra” új kört indít; az „Eldobás” végleg törli őket.
        </p>
      </div>
    </div>
  )
}
