"use client"

import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Filter, RotateCcw } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { countTaskGroups, emptyTaskFilters } from '../task-filters'
import { TaskFilterGroups, type TaskFilterGroupsProps } from './TaskFilterGroups'

interface TaskFilterModalProps extends TaskFilterGroupsProps {
  onClose: () => void
}

// Mount on open so canceled edits never affect the sidebar or the next draft.
export function TaskFilterModal({ onClose, filters, onChange, ...groups }: TaskFilterModalProps) {
  const { t } = useLocalization()
  const [draft, setDraft] = useState(filters)
  const count = countTaskGroups(draft)
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="md">
        <DialogForm onSubmit={event => { event.preventDefault(); onChange(draft); onClose() }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Filter className="size-5" />{t('controlCenter.filter.title')}
              {count > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums" aria-label={t('activeFilters')}>{count}</span>}
            </DialogTitle>
            <DialogDescription>
              {t('controlCenter.filter.desc')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <TaskFilterGroups {...groups} filters={draft} onChange={setDraft} />
          </DialogBody>
          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="ghost" size="sm" className="gap-1" disabled={!count} onClick={() => setDraft(emptyTaskFilters(filters.dueDate))}>
              <RotateCcw className="size-4" />{t('controlCenter.filter.reset')}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>{t('controlCenter.filter.cancel')}</Button>
              <Button type="submit" data-permission="allow">{t('controlCenter.filter.apply')}</Button>
            </div>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  )
}