import { useSyncExternalStore } from 'react'
import { fieldShareOrder, fieldShotsVersion, localFieldShots, pendingDiffGroups, sentDiffIds, subscribeFieldShots, type DiffGroup, type FieldPhoto } from '../lib/stopFieldPhotos'

// Egy megálló még el nem küldött eltérés-fotói fajtánként, a küldés sorrendjében.
// A kijelzőfotó üzenete után az app ezeket kínálja egymás után: mindegyik külön üzenet, saját szöveggel.
// Magától frissül, ha új kép készül, törlődik, vagy egy csoport kiment.
export function useDiffSendQueue(stopId: string, fieldPhotos?: Record<string, FieldPhoto[]>): DiffGroup[] {
  useSyncExternalStore(subscribeFieldShots, fieldShotsVersion)
  return pendingDiffGroups(fieldShareOrder(fieldPhotos, localFieldShots(stopId)), sentDiffIds(stopId))
}
