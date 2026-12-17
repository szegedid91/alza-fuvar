// A vezetői csempék (kezdőlap és „Több” oldal közös listája) — csoportonként.
import type { IconName } from '../components/Icon'

export interface HubItem { to: string; icon: IconName; title: string; desc: string; group?: string; badge?: number }
// Számok a csempéken: mire kell ránézni
export interface HomeCounts { pending: number; issues: number; help: number; boxNotes: number; swaps: number }

export const HUB_GROUPS = ['Napi munka', 'Emberek és autók', 'Pénz és kimutatás', 'Előzmények', 'Fiók és beállítások'] as const

export function managerHubItems(isAdmin: boolean, counts?: HomeCounts): HubItem[] {
  const hub: HubItem[] = [
    { group: 'Napi munka', to: '/attekintes', icon: 'layout-dashboard', title: 'Áttekintés', desc: 'Ki hol tart ma' },
    { group: 'Napi munka', to: '/beosztas-szerkeszto', icon: 'calendar', title: 'Beosztás', desc: 'Napi, heti, naptár', badge: counts?.swaps },
    { group: 'Napi munka', to: '/jaratok', icon: 'map', title: 'Járatok', desc: 'Boxok sorrendje, terv' },
    { group: 'Napi munka', to: '/terkep', icon: 'map-pin', title: 'Térkép', desc: 'Autók élőben' },
    { group: 'Napi munka', to: '/elo-nezet', icon: 'life-buoy', title: 'Élő nézet', desc: 'Segítség, ha elakad', badge: counts?.help },
    // Jóváhagyás: a szabad regisztráció ki van kapcsolva (csak meghívóval lehet belépni), ezért a csempe csak akkor
    // jelenik meg, ha mégis van jóváhagyásra váró fiók
    ...((counts?.pending ?? 0) > 0 ? [{ group: 'Emberek és autók', to: '/jovahagyas', icon: 'user-check', title: 'Jóváhagyás', desc: 'Új regisztrációk', badge: counts?.pending } as HubItem] : []),
    { group: 'Emberek és autók', to: '/tagok', icon: 'users', title: 'Tagok', desc: 'Szerepek, meghívók' },
    { group: 'Emberek és autók', to: '/emberek', icon: 'user', title: 'Adatlapok', desc: 'Egy ember minden adata, diagramokkal' },
    { group: 'Emberek és autók', to: '/autok', icon: 'truck', title: 'Autók', desc: 'QR-kódok, kategóriák' },
    { group: 'Emberek és autók', to: '/hibak', icon: 'wrench', title: 'Autó-hibák', desc: 'Bejelentések', badge: counts?.issues },
    { group: 'Pénz és kimutatás', to: '/riportok', icon: 'trending-up', title: 'Riportok', desc: 'Ki mikor hol dolgozott, órák, üzemanyag' },
    { group: 'Pénz és kimutatás', to: '/elolegek', icon: 'wallet', title: 'Előleg / levonás', desc: 'Rögzítés' },
    { group: 'Pénz és kimutatás', to: '/bizonyitek', icon: 'camera', title: 'Bizonyíték-fotók', desc: 'Kosz, törés' },
    { group: 'Előzmények', to: '/box-lapok', icon: 'package', title: 'Box-lapok', desc: 'Napi szállítási lapok' },
    { group: 'Előzmények', to: '/tortenet', icon: 'history', title: 'Előzmények', desc: 'Autók, cserék, események' },
    { group: 'Előzmények', to: '/kepek', icon: 'image', title: 'Képek', desc: 'Autó, nap, ember szerint' },
    { group: 'Előzmények', to: '/boxok', icon: 'map-pin', title: 'AlzaBoxok', desc: 'Hol van a box?', badge: counts?.boxNotes },
    { group: 'Fiók és beállítások', to: '/beallitasok', icon: 'wrench', title: 'Beállítások', desc: 'Telephely, körbefotózás, sablonok' },
    { group: 'Fiók és beállítások', to: '/profil', icon: 'user', title: 'Profil', desc: 'Adataim, értesítések, kilépés' },
  ]
  if (isAdmin) {
    hub.push({ group: 'Pénz és kimutatás', to: '/ber', icon: 'calculator', title: 'Bér / kimutatás', desc: 'Bér, hónapzárás, Excel' })
    hub.push({ group: 'Pénz és kimutatás', to: '/statisztika', icon: 'target', title: 'Statisztika', desc: 'Átlagok, rangsorok' })
    hub.push({ group: 'Előzmények', to: '/naplo', icon: 'scroll', title: 'Napló', desc: 'Ki mit módosított' })
    hub.push({ group: 'Előzmények', to: '/jarat-valtozasok', icon: 'map', title: 'Járat-változások', desc: 'Melyik járat mikor él, és mi változott benne' })
  }
  return hub
}

// Egy csoport jelzéseinek összege (az összecsukott csoport fejlécére)
export function groupBadge(items: HubItem[], group: string): number {
  return items.filter((i) => i.group === group).reduce((s, i) => s + (i.badge ?? 0), 0)
}
