"use client"

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { PenTool, Plus } from '@/app/components/ui/icons'
import { SelectorListSkeleton } from '@/app/components/ui/selector-list-skeleton'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/app/components/ui/popover'
import type { CopywritingItem } from '@/app/copywriting/copywriting-model'

export function CopyPicker({ siteId, disabled, onInsert }: {
  siteId: string; disabled: boolean; onInsert: (item: Pick<CopywritingItem, 'id' | 'content'>) => void
}) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [library, setLibrary] = useState<{ items: CopywritingItem[]; canWrite: boolean } | 'error' | null>(null)
  const inserted = useRef(false)

  useEffect(() => {
    if (!open) return
    let active = true
    import('@/app/copywriting/actions').then(({ getCopywriting }) => getCopywriting(siteId))
      .then(({ items, canWrite }) => {
        if (active) setLibrary({ canWrite, items: items.filter(item => item.status !== 'archived' && item.content?.trim()) })
      }).catch(() => { if (active) setLibrary('error') })
    return () => { active = false }
  }, [open, siteId])

  const query = search.trim().toLowerCase()
  const matches = library && library !== 'error'
    ? library.items.filter(item => `${item.title} ${item.content}`.toLowerCase().includes(query)) : []
  return <Popover open={open} onOpenChange={next => {
    if (next) { setSearch(''); setLibrary(null); inserted.current = false }
    setOpen(next)
  }}>
    <PopoverTrigger asChild>
      <Button type="button" data-composer-tool variant="secondary" size="sm" disabled={disabled} className="col-start-1 row-start-1 h-8 justify-self-start gap-1.5 rounded-full px-3"
        aria-label={t('chat.copy.insert')} title={t('chat.copy.insert')}>
        <PenTool aria-hidden className="h-4 w-4 [&>svg]:-scale-x-100" />
        <span data-tool-label>{t('layout.sidebar.copywriting')}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" align="start" aria-label={t('chat.copy.insert')} className="w-80 max-w-[calc(100vw-2rem)] space-y-2 p-3"
      onCloseAutoFocus={event => { if (inserted.current) event.preventDefault() }}>
      <input aria-label={t('chat.copy.search')} placeholder={t('chat.copy.search')} value={search}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
        onChange={event => setSearch(event.target.value)} className="w-full rounded-md border bg-background px-2 py-1 text-sm" />
      <div className="max-h-56 overflow-y-auto text-sm">
        {library === null ? <SelectorListSkeleton kind="copy" label={t('chat.copy.loading')} />
          : library === 'error' ? <p role="alert">{t('chat.copy.error')}</p>
          : !matches.length ? <p role="status">{t('chat.copy.empty')}</p>
          : matches.map(item => <button key={item.id} type="button" disabled={disabled}
            className="block w-full rounded-md p-2 text-left hover:bg-muted focus-visible:bg-muted"
            onClick={() => { inserted.current = true; setOpen(false); onInsert({ id: item.id, content: item.content }) }}>
            <span className="line-clamp-2 break-words font-medium leading-snug">{item.title}</span>
            <span className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground">{item.content}</span>
          </button>)}
      </div>
      {!disabled && library && library !== 'error' && library.canWrite && <div className="border-t pt-2">
        <PopoverClose asChild>
          <Link href="/copywriting?new=true" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus aria-hidden className="h-4 w-4" /> {t('copywriting.screen.new')}
          </Link>
        </PopoverClose>
      </div>}
    </PopoverContent>
  </Popover>
}