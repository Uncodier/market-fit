import { useId, useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { ChevronDown, Users } from '@/app/components/ui/icons'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import type { DirectoryRow } from '@/app/hr/people-contract'
import { cn } from '@/lib/utils'

type Employee = DirectoryRow & { employment_active: boolean }
type ChartProps = {
  people: Employee[]
  profile: (id: string, label: string) => ReactNode
  manager: (employee: DirectoryRow) => ReactNode
}

export function ReportingChart({ people, profile, manager }: ChartProps) {
  const { t } = useLocalization()
  const visible = new Set(people.map(person => person.id))
  const teams = new Map<string, Employee[]>()
  const roots: Employee[] = []
  for (const person of people) {
    if (!person.manager_id || !visible.has(person.manager_id)) roots.push(person)
    else {
      const team = teams.get(person.manager_id) ?? []
      team.push(person)
      teams.set(person.manager_id, team)
    }
  }
  return <SectionCard>
    <SectionCardHeader title={t('workforce.org.lines')} description={t('workforce.org.chartHint')} />
    <SectionCardContent className="border-t bg-muted/30 p-3 sm:p-5">
      <ul className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
        {roots.map(person => <PersonNode key={person.id} {...{ person, profile, manager, teams }} depth={0} />)}
      </ul>
    </SectionCardContent>
  </SectionCard>
}

function PersonNode({ person, teams, depth, profile, manager }: Omit<ChartProps, 'people'> & {
  person: Employee; teams: Map<string, Employee[]>; depth: number
}) {
  const { t } = useLocalization()
  const [expanded, setExpanded] = useState(true)
  const listId = useId()
  const children = teams.get(person.id)
  const initials = person.display_name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('')
  const reportLabel = t('workforce.org.reports', { count: children?.length ?? 0 })
  return <li className="min-w-0">
    <div className={cn('relative rounded-xl border bg-card p-3 shadow-sm', children && 'border-primary/30')}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold uppercase text-muted-foreground', children && 'bg-primary text-primary-foreground')}>{initials}</span>
        <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
          {profile(person.id, person.display_name)}
          {person.job_title && <p className="text-xs text-muted-foreground">{person.job_title}</p>}
          {person.department && <span className="mt-1.5 inline-block rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{person.department}</span>}
          {!person.employment_active && <p className="mt-1 text-xs text-muted-foreground">{t('workforce.org.formerEmployee')}</p>}
          {person.needs_reassignment && <p className="mt-1 text-xs font-medium">{t('workforce.org.reassign')}</p>}
          {depth === 0 && person.manager_id && <p className="mt-1 text-xs text-muted-foreground">{t('workforce.org.reportsTo')}: {manager(person)}</p>}
        </div>
      </div>
      {children && <Button type="button" variant="ghost" size="sm" aria-label={`${person.display_name}: ${reportLabel}`} aria-expanded={expanded} aria-controls={listId}
        className="mt-2 h-auto min-h-8 w-full justify-start gap-2 border-t px-1 py-1 text-xs text-muted-foreground" onClick={() => setExpanded(!expanded)}>
        <Users aria-hidden className="size-3.5 shrink-0"/><span className="whitespace-normal text-left">{reportLabel}</span><ChevronDown aria-hidden className={cn('ml-auto size-4 shrink-0', !expanded && '-rotate-90')}/>
      </Button>}
    </div>
    {children && <ul id={listId} hidden={!expanded} className={cn('space-y-2 border-l pt-2 [&>li]:relative [&>li]:before:absolute [&>li]:before:top-6 [&>li]:before:right-full [&>li]:before:w-3 [&>li]:before:border-t', depth < 3 ? 'ml-3 pl-3 sm:ml-5' : 'pl-1 [&>li]:before:w-1')}>
      {children.map(child => <PersonNode key={child.id} person={child} {...{ teams, profile, manager }} depth={depth + 1} />)}
    </ul>}
  </li>
}