"use client"

import { useMemo, useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useCollectionGrouping } from '@/app/hooks/use-collection-grouping'
import { getGroupMoveTarget, groupCollection, type CollectionGroup, type GroupingField, type GroupMove } from '@/lib/collections/grouping'
import { GroupDragCard, GroupDropArea, GroupedCardDrag } from './grouped-card-drag'
import { Badge } from './badge'
import { Button } from './button'
import { GroupingSelector } from './grouping-selector'
import { cn } from '@/lib/utils'

interface BoardCards<T> {
  getKey: (row: T) => string
  renderCard: (row: T, ordered: T[]) => ReactNode
}

/** Without an explicit field editor this remains a read-only grouping, not a status board. */
export function CollectionGroupingBoard<T>({ groups, getKey, renderCard, move, headerClassName }: BoardCards<T> & {
  groups: readonly CollectionGroup<T>[]
  move?: GroupMove<T>
  headerClassName?: string
}) {
  const { t } = useLocalization()
  const [limits, setLimits] = useState<Record<string, number>>({})
  const visible = useMemo(() => groups.map(group => ({ ...group, total: group.rows.length,
    rows: group.rows.slice(0, limits[group.key] ?? 50),
  })), [groups, limits])
  const ordered = useMemo(() => visible.flatMap(group => group.rows), [visible])
  const targets = useMemo(() => new Map(groups.map(group => [group.key, move && getGroupMoveTarget(group, move)])), [groups, move])
  const board = (saving: boolean) => <div className="w-full min-w-0 overflow-x-auto pb-4" aria-busy={saving || undefined}>
    <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8">
      {visible.map(group => <section key={group.key} aria-label={group.label} className="w-80 max-w-[85vw] shrink-0 overflow-hidden rounded-md border bg-muted/30">
        <header className={cn("flex items-center justify-between gap-2 border-b bg-background p-3", headerClassName)}>
          <h3 className="break-words text-sm font-medium">{group.label}</h3>
          <Badge variant="outline">{group.total}</Badge>
        </header>
        {move ? <GroupDropArea id={group.key} disabled={saving || targets.get(group.key) === undefined}>
          {group.rows.map((row, index) => <GroupDragCard key={getKey(row)} id={getKey(row)} index={index}
            disabled={saving || move.getTarget(row) === undefined || move.canMove?.(row) === false || !groups.some(g => g.key !== group.key && targets.get(g.key) !== undefined)}>
            {renderCard(row, ordered)}
          </GroupDragCard>)}
        </GroupDropArea> : <div className="space-y-2 p-2">{group.rows.map(row => <div key={getKey(row)}>{renderCard(row, ordered)}</div>)}</div>}
          {group.rows.length < group.total && <Button type="button" variant="outline" size="sm" className="w-full"
            onClick={() => setLimits(prev => ({ ...prev, [group.key]: (prev[group.key] ?? 50) + 50 }))}>
            {t('collectionGrouping.showMore')}
          </Button>}
      </section>)}
    </div>
  </div>
  return move ? <GroupedCardDrag {...{ groups, move, getKey }}>{board}</GroupedCardDrag> : board(false)
}

export function GroupableBoard<T>({ rows, fields, defaultLabel, getKey, renderCard, children, renderLayout, headerClassName }: BoardCards<T> & {
  rows: readonly T[]
  fields: readonly GroupingField<T>[]
  defaultLabel: string
  children: ReactNode
  renderLayout?: (toolbar: ReactNode, board: ReactNode) => ReactNode
  headerClassName?: string
}) {
  const { t } = useLocalization()
  const { field, value, suggestions, onChange } = useCollectionGrouping(rows, fields, 'native')
  const groups = useMemo(() => field && groupCollection(rows, field, t('collectionGrouping.missing')), [rows, field, t])
  const toolbar = suggestions.length > 0 && <div className="mb-2 flex justify-end px-4 md:px-8">
    <GroupingSelector {...{ value, onChange, suggestions }} defaults={[{ value: 'native', label: defaultLabel }]} />
  </div>
  const board = groups ? <CollectionGroupingBoard key={value} {...{ groups, getKey, renderCard, headerClassName }} move={field?.move} /> : children
  return renderLayout ? renderLayout(toolbar, board) : <>{toolbar}{board}</>
}