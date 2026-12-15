import { useId, useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { ChevronDown, Folder, NetworkTree, Users } from '@/app/components/ui/icons'
import { SectionCard, SectionCardContent, SectionCardDescription, SectionCardHeader, SectionCardTitle } from '@/app/components/ui/section-card'
import type { DirectoryRow } from '@/app/hr/people-contract'
import { cn } from '@/lib/utils'
import styles from './reporting-chart.module.css'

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
  return <SectionCard className={styles.chart}>
    <SectionCardHeader className="flex-row items-center gap-3 px-4 sm:px-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
        <NetworkTree aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <SectionCardTitle>{t('workforce.org.chart')}</SectionCardTitle>
        <SectionCardDescription>{t('workforce.org.chartHint')}</SectionCardDescription>
      </div>
    </SectionCardHeader>
    <SectionCardContent className={cn(styles.canvas, 'border-t px-3 py-6 sm:px-6 sm:py-8')}>
      <ul role="list" className={styles.forest}>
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
  const reports = teams.get(person.id)
  const initials = person.display_name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('')
  const reportLabel = t('workforce.org.reports', { count: reports?.length ?? 0 })
  return <li className={styles.node}>
    <div className={cn(styles.person, 'relative rounded-xl border bg-card p-3 shadow-sm', reports && 'border-indigo-300 dark:border-indigo-500/50')}>
      <div className="flex items-start gap-2.5">
        <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-lg text-xs font-semibold uppercase', reports ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200' : 'bg-secondary text-secondary-foreground')}>{initials}</span>
        <div className="min-w-0 flex-1 text-sm leading-5 [overflow-wrap:anywhere] [&>a]:font-semibold">
          {profile(person.id, person.display_name)}
          {person.job_title && <p className="text-xs text-muted-foreground">{person.job_title}</p>}
        </div>
        {reports && <Button type="button" variant="ghost" size="sm" aria-label={`${person.display_name}: ${reportLabel}`} title={reportLabel}
          aria-expanded={expanded} aria-controls={listId} className="min-h-8 shrink-0 gap-1 rounded-lg bg-indigo-50 p-1.5 text-xs tabular-nums text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
          onClick={() => setExpanded(value => !value)}>
          <Users aria-hidden className="size-3.5" />{reports.length}<ChevronDown aria-hidden className={cn('size-3.5', !expanded && '-rotate-90')} />
        </Button>}
      </div>
      {person.department && <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">
        <Folder aria-hidden className="size-3 shrink-0" /><span className="[overflow-wrap:anywhere]">{person.department}</span>
      </span>}
      {!person.employment_active && <p className="mt-2 text-xs text-muted-foreground">{t('workforce.org.formerEmployee')}</p>}
      {person.needs_reassignment && <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-200">{t('workforce.org.reassign')}</p>}
      {depth === 0 && person.manager_id && <p className="mt-2 border-t pt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{t('workforce.org.reportsTo')}: {manager(person)}</p>}
    </div>
    {reports && <ul role="list" id={listId} hidden={!expanded} className={cn(styles.reports, depth >= 3 && styles.deep)}>
      {reports.map(child => <PersonNode key={child.id} person={child} {...{ teams, profile, manager }} depth={depth + 1} />)}
    </ul>}
  </li>
}