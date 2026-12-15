'use client'

import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'

export function useAttendanceBranches(actorId:string, siteId:string) {
  return useSWR(['attendance-branches', actorId, siteId], async () => {
    const { data, error } = await createClient().from('locations').select('id,name')
      .eq('site_id', siteId).eq('is_active', true).order('name').limit(500)
    if (error) throw new Error('Branches unavailable')
    return z.array(z.object({ id: z.string().uuid(), name: z.string() })).parse(data)
  })
}
