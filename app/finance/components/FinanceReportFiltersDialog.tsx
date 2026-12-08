"use client"

import { useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import {
  Dialog, DialogBody, DialogClose, DialogContent, DialogDescription,
  DialogFooter, DialogForm, DialogHeader, DialogTitle, DialogTrigger,
} from '@/app/components/ui/dialog'
import { Filter } from '@/app/components/ui/icons'
import { cn } from '@/lib/utils'
import type { AccountingAccount } from '@/app/types'
import type { FinanceReportTab } from '../report-types'
import { emptyFinanceReportFilters, reportAccountTypes, type FinanceReportFilters } from '../report-filters'

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value]
}

function FilterOption({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted/50">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-4 shrink-0" />
      {children}
    </label>
  )
}

export function FinanceReportFiltersDialog({ tab, accounts, filters, legacyScope, onApply }: {
  tab: FinanceReportTab
  accounts?: Record<string, AccountingAccount>
  filters: FinanceReportFilters
  legacyScope: boolean
  onApply: (filters: FinanceReportFilters) => void
}) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(filters)
  const [search, setSearch] = useState('')
  const count = filters.codes.length + filters.types.length + Number(legacyScope)
  const label = `${t('finance.filters.title')}${count ? ` (${count})` : ''}`
  const types = reportAccountTypes(tab)
  const query = search.trim().toLowerCase()
  const options = accounts && Object.values(accounts)
    .filter(account => types.includes(account.type) && `${account.code} ${account.label}`.toLowerCase().includes(query))
    .sort((a, b) => a.code.localeCompare(b.code))

  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) { setDraft(filters); setSearch('') }
      setOpen(next)
    }}>
      <DialogTrigger asChild>
        <ToolbarIconButton label={label} variant="secondary" disabled={!accounts}
          className={cn('md:h-9 md:w-9', count > 0 && 'ring-1 ring-inset ring-primary')}>
          <Filter className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>
      </DialogTrigger>
      <DialogContent flush>
        <DialogForm onSubmit={event => { event.preventDefault(); onApply(draft); setOpen(false) }}>
          <DialogHeader>
            <DialogTitle>{t('finance.filters.title')}</DialogTitle>
            <DialogDescription>{t('finance.filters.description')}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            <fieldset>
              <legend className="mb-1 text-sm font-semibold">{t('finance.filters.categories')}</legend>
              <div className="grid grid-cols-2">
                {types.map(type => (
                  <FilterOption key={type} checked={draft.types.includes(type)}
                    onChange={() => setDraft(prev => ({ ...prev, types: toggle(prev.types, type) }))}>
                    {t(`accounting.filter.${type}`)}
                  </FilterOption>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">{t('accounting.accounts')}</legend>
              <Input type="search" aria-label={t('finance.filters.search')} placeholder={t('finance.filters.search')}
                value={search} onChange={event => setSearch(event.target.value)} />
              {options?.length ? options.map(({ code, label }) => (
                <FilterOption key={code} checked={draft.codes.includes(code)}
                  onChange={() => setDraft(prev => ({ ...prev, codes: toggle(prev.codes, code) }))}>
                  <span className="tabular-nums text-muted-foreground">{code}</span><span>{label}</span>
                </FilterOption>
              )) : <p className="text-sm text-muted-foreground">{t('accounting.noAccountsFound')}</p>}
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" className="sm:mr-auto"
              onClick={() => { setDraft(emptyFinanceReportFilters); setSearch('') }}>{t('finance.filters.clear')}</Button>
            <DialogClose asChild><Button type="button" variant="outline">{t('cancel')}</Button></DialogClose>
            <Button type="submit">{t('finance.filters.apply')}</Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  )
}