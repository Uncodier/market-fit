'use client'

import { useRef, useState } from 'react'
import { DragDropContext, type DropResult } from '@hello-pangea/dnd'
import { Badge } from '@/app/components/ui/badge'
import { CollectionGroupingBoard } from '@/app/components/ui/collection-grouping-board'
import { groupCollection, type GroupingField } from '@/lib/collections/grouping'
import { useCollectionGrouping } from '@/app/hooks/use-collection-grouping'
import { GroupDragCard, GroupDropArea } from '@/app/components/ui/grouped-card-drag'
import { CandidateLink, followUp, OpeningLink, Status, type CollectionProps } from './collections'
import { stages, type Application, type Save, type Workspace } from './model'

export function useApplicationGrouping(data?:Workspace) {
  const opening = (row:Application)=>data?.jobs.find(job=>job.id===row.job)
  return useCollectionGrouping<Application>(data?.rows??[],[
    { value:'job', label:'Opening', getValue:row=>opening(row)?.title },
    { value:'location', label:'Location', getValue:row=>opening(row)?.location },
    { value:'department', label:'Department', getValue:row=>opening(row)?.department },
  ],'stage')
}

export function ApplicationBoard({ data, select, profile, linkJobs, save, field }: CollectionProps & { save?: Save; field?:GroupingField<Application> }) {
  const [now] = useState(() => Date.now())
  const lifted = useRef<{ id: string; version: number } | null>(null)
  const opening = (row: Application) => data.jobs.find(job => job.id === row.job)
  const editable = !!save && ['owner', 'recruiter', 'manager'].includes(data.role)
  const movable = (row: Application) => editable && row.stage === 'Applied' && !row.erased && !!opening(row)?.active
  const drag = data.rows.some(movable)
  const byStage=stages.flatMap(stage=>data.rows.filter(row=>row.stage===stage))
  const card = (row: Application,ordered=byStage) => <article
    className="relative grid w-full gap-2 rounded-lg border bg-background p-4 text-left text-sm shadow-sm hover:border-primary focus-within:ring-2">
    <CandidateLink {...{row,select,profile,ordered}} className="break-words text-left font-semibold after:absolute after:inset-0 hover:underline">{row.name}</CandidateLink>
    <span className="break-words"><OpeningLink {...{row,data,linkJobs}}/></span>
    <span className="text-xs text-muted-foreground">{followUp(row, data, now)}</span>
    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <Status label={row.stage} />{row.created.slice(0, 10)}
    </span>
  </article>

  // Native workflow destinations must work even with no existing cards in Screening.
  function drop({ destination, source, draggableId, reason }: DropResult) {
    const snapshot = lifted.current
    lifted.current = null
    if (!save || reason !== 'DROP' || source.droppableId !== 'Applied' || destination?.droppableId !== 'Screening') return
    const row = data.rows.find(item => item.id === draggableId)
    if (!row || !movable(row) || snapshot?.id !== row.id || snapshot.version !== row.version) return
    void save({ action: 'stage', id: row.id, version: row.version, stage: 'Screening' })
  }
  const columns = <div className="w-full min-w-0 overflow-x-auto pb-3">
    <div className="flex w-max gap-4">
      {stages.map(stage => {
        const rows = data.rows.filter(row => row.stage === stage)
        return <section key={stage} aria-label={stage} className="w-72 max-w-[82vw] rounded-xl border bg-muted/40">
          <header className="flex items-center justify-between rounded-t-xl border-b bg-background p-3">
            <Status label={stage} /><Badge variant="outline">{rows.length}</Badge>
          </header>
          {drag ? <GroupDropArea id={stage} disabled={stage !== 'Screening'}>
            {rows.map((row, index) => <GroupDragCard key={row.id} id={row.id} index={index} disabled={!movable(row)}>
              {card(row)}
            </GroupDragCard>)}
          </GroupDropArea> : <div className="min-h-16 space-y-2 p-2">{rows.map(row => <div key={row.id}>{card(row)}</div>)}</div>}
        </section>
      })}
    </div>
  </div>
  if (field) return <CollectionGroupingBoard groups={groupCollection(data.rows,field,'Not set')} getKey={row=>row.id} renderCard={card}/>
  return drag ? <DragDropContext onBeforeDragStart={({ draggableId }) => {
      const row = data.rows.find(item => item.id === draggableId)
      lifted.current = row && movable(row) ? { id: row.id, version: row.version } : null
    }} onDragEnd={drop}>
      <p className="mb-2 text-xs text-muted-foreground">Drag Applied cards to Screening. Open a card for other actions.</p>
      {columns}
    </DragDropContext> : columns
}