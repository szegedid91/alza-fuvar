import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { useRealtimeInvalidate } from './useRealtime'

export interface RouteOption { route_id: string; code: string; stops: number }
export interface RouteQuestion { ask: boolean; round?: number; plate?: string | null; routes?: RouteOption[] }

// „Melyik járatot viszed?” — kell-e kérdezni, és melyik járatok szabadok. A szerver dönt: a futár a többiek
// beosztását nem látja. Hibánál (pl. nincs térerő) nincs adat, tehát nem kérdezünk és senkit nem tartunk fel.
// `enabled`: csak megérkezés után, kiindulás előtt, becsekkolva, Box-napon kérdezünk.
export function useRouteQuestion(enabled: boolean) {
  const { profile } = useAuth()
  const { currentWorkspaceId } = useWorkspace()
  // ha a vezető közben beírja a járatot (vagy a társ választ), a kérdés magától eltűnik
  useRealtimeInvalidate(enabled ? currentWorkspaceId : null, ['shifts'], [['route-question']])
  return useQuery({
    queryKey: ['route-question', currentWorkspaceId, profile?.id],
    enabled: enabled && !!currentWorkspaceId && !!profile?.id,
    refetchInterval: 60_000,
    staleTime: 0,
    retry: 1,
    queryFn: async (): Promise<RouteQuestion> => {
      const { data, error } = await supabase.rpc('route_question')
      if (error) throw error
      return (data ?? { ask: false }) as unknown as RouteQuestion
    },
  })
}
