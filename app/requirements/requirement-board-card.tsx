import { Badge } from '@/app/components/ui/badge'
import { Target } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { PRIORITY_COLORS, type Requirement } from './kanban-presentation'

export const requirementCardClass = 'mb-2 block w-full cursor-pointer rounded-md border bg-card px-4 py-3 text-left shadow-sm transition-shadow hover:shadow-md'

export function RequirementBoardCard({ row }: { row: Requirement }) {
  const { t } = useLocalization()
  const segments = row.segmentNames ?? []
  return <>
    <div className="mb-2 flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-medium">{row.title}</h3>
        <span className="text-xs text-muted-foreground">{t(`requirements.type.${row.type}`)}</span>
      </div>
      <Badge className={PRIORITY_COLORS[row.priority]}>{t(`requirements.priority.${row.priority}`)}</Badge>
    </div>
    <p className="mb-2 line-clamp-2 text-xs text-muted-foreground">{row.description}</p>
    <div className="space-y-2 border-t pt-2 text-xs text-muted-foreground">
      {segments.length > 0 && <div className="flex gap-1">
        <Badge variant="outline" className="truncate">{segments[0]}</Badge>
        {segments.length > 1 && <Badge variant="outline">+{segments.length - 1}</Badge>}
      </div>}
      <div className="flex items-center gap-1"><Target aria-hidden className="size-3 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{row.campaignNames?.[0] || t('requirements.list.noCampaign')}</span>
        <span>{row.budget != null ? `$${row.budget.toLocaleString()}` : t('requirements.kanban.noBudget')}</span>
      </div>
    </div>
  </>
}