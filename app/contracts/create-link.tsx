'use client'

import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { Button } from '@/app/components/ui/button'
import { DropdownMenuItem } from '@/app/components/ui/dropdown-menu'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { PenTool } from '@/app/components/ui/icons'
import { getDemoSiteId } from '@/lib/demo-utils'

type CreateContractLinkProps = {
  siteId?: string
  origin: 'lead' | 'deal' | 'quote' | 'subscription'
  id: string
  asMenuItem?: boolean
}

export function CreateContractLink({ siteId, origin, id, asMenuItem }: CreateContractLinkProps) {
  const screens = useOptionalScreenAccess()
  const scope = screens?.verifiedWorkspaceLists
  if (!siteId || !scope?.isAdmin || scope.siteId !== siteId || getDemoSiteId() || !screens?.canAccessNavKey('salesContracts')) return null
  const link = (
    <NavigationLink href={`/contracts/new?${origin}=${encodeURIComponent(id)}`}>
      <PenTool className="mr-2 size-4" />
      Create contract
    </NavigationLink>
  )
  return asMenuItem
    ? <DropdownMenuItem asChild>{link}</DropdownMenuItem>
    : <Button asChild variant="ghost" size="sm">{link}</Button>
}