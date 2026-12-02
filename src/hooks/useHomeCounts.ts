import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useWorkspace } from '../context/WorkspaceContext'
import type { HomeCounts } from '../lib/managerHub'

// Számok a vezető kezdőlapján és a csempéken: mire kell ránézni (jóváhagyásra váró fiók, nyitott autó-hiba,
// élő segítségkérés, Box-megjegyzés, cserekérés)
export function useHomeCounts(enabled: boolean) {
  const { currentWorkspaceId } = useWorkspace()
  return useQuery<HomeCounts>({
    queryKey: ['home-counts', currentWorkspaceId],
    enabled: enabled && !!currentWorkspaceId,
    refetchInterval: 60000,
    queryFn: async () => {
      const ws = currentWorkspaceId!
      const [p, i, h, bn, sw] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('car_issues').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).neq('status', 'resolved'),
        supabase.from('help_sessions').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('ended_at', null).gt('last_seen_at', new Date(Date.now() - 90_000).toISOString()),
        supabase.from('box_notes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('status', 'pending'),
        supabase.from('swap_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('status', 'pending'),
      ])
      return { pending: p.count ?? 0, issues: i.count ?? 0, help: h.count ?? 0, boxNotes: bn.count ?? 0, swaps: sw.count ?? 0 }
    },
  })
}
