'use client'

import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { Button } from '@/app/components/ui/button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { PenTool } from '@/app/components/ui/icons'
import { getDemoSiteId } from '@/lib/demo-utils'

export function CreateContractLink({ siteId, origin, id }: {siteId?:string;origin:'lead'|'deal'|'quote'|'subscription'; id:string}) {
  const screens = useOptionalScreenAccess()
  const scope = screens?.verifiedWorkspaceLists
  if (!siteId || !scope?.isAdmin || scope.siteId !== siteId || getDemoSiteId() || !screens?.canAccessNavKey('salesContracts')) return null
  return <Button asChild variant="ghost" size="sm">
    <NavigationLink href={`/contracts/new?${origin}=${encodeURIComponent(id)}`}><PenTool className="mr-2 size-4"/>Create contract</NavigationLink>
  </Button>
}