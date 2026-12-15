'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { Plus } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useSite } from '@/app/context/SiteContext'
import { getDemoSiteId } from '@/lib/demo-utils'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { useTopbarDialogScope } from './topbar-dialog-scope'
import { notifyEmployeeProfileCreated } from '@/app/hr/employee-profile-events'
import { FieldsSkeleton } from '@/app/hr/people-skeletons'
import { Provision } from '@/app/hr/employer-controls'
import { readBranches } from '@/app/hr/people-actions'
import { scopeSchema, type Branch, type Scope } from '@/app/hr/people-contract'

function CreateProfileBody({ scope, onBusyChange }: { scope: Scope; onBusyChange: (busy: boolean) => void }) {
  const { t } = useLocalization()
  const { site, actor } = scope
  const [branches, setBranches] = useState<Branch[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    readBranches({ site, actor }).then(rows => { if (active) setBranches(rows) }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [site, actor, attempt])

  if (failed) return <DialogBody className="space-y-3">
    <p role="alert">{t('workforce.org.createProfile.branchError')}</p>
    <Button type="button" variant="outline" onClick={() => { setFailed(false); setAttempt(value => value + 1) }}>
      {t('common.retry')}
    </Button>
  </DialogBody>
  if (!branches) return <DialogBody><FieldsSkeleton label={t('workforce.hr.loading')}/></DialogBody>
  return <Provision scope={scope} branches={branches} onBusyChange={onBusyChange} linkToProfile
    refresh={async () => notifyEmployeeProfileCreated(scope)} />
}

function EmployeeAction({ scope, branches }: { scope: Scope; branches?: never } | { scope?: never; branches: Branch[] }) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const label = t('workforce.org.createProfile.action')

  return <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value) }}>
    <DialogTrigger asChild>
      <Button type="button" size="sm" className="h-9 gap-2 rounded-full" aria-label={label} title={label}>
        <Plus className="size-4 shrink-0" aria-hidden /><span className="hidden sm:inline">{label}</span>
      </Button>
    </DialogTrigger>
    <DialogContent aria-busy={busy} busy={busy} closeLabel={t('workforce.hr.close')}>
      <DialogHeader>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>{t('workforce.org.createProfile.description')}</DialogDescription>
      </DialogHeader>
      {open && (scope ? <CreateProfileBody scope={scope} onBusyChange={setBusy} /> : <Provision branches={branches} />)}
    </DialogContent>
  </Dialog>
}

export default function OrganizationChartTopBarAction() {
  const { siteId, actorId } = useTopbarDialogScope('organizationChart')
  const { currentSite, isLoading } = useSite()
  const access = useScreenAccess()
  const demoId = getDemoSiteId()
  if (demoId) {
    const demo = !isLoading && demoId === currentSite?.id ? getWorkforceDemo(demoId) : null
    return demo ? <EmployeeAction key={demo.siteId} branches={demo.branches} /> : null
  }

  const proof = access.verifiedWorkspaceLists // Only available for a verified, unrestricted actor and site.
  const scope = scopeSchema.safeParse({ site: siteId, actor: actorId })
  if (!scope.success || !proof?.isAdmin || proof.siteId !== siteId || proof.actorId !== actorId) return null

  return <EmployeeAction key={`${scope.data.site}:${scope.data.actor}`} scope={scope.data} />
}