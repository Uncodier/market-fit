"use client"

import { useEffect, useState } from "react"
import type { RelationSelectValue } from "@/app/components/ui/relation-select"
import { CustomerRelationSelect } from "@/app/pos/components/PosCustomerSelect"
import { searchReservationCustomers } from "../customer-search-actions"

export function ReservationCustomerSelect({ siteId, leadValue, setLeadValue, t, clearable }: {
  siteId: string
  leadValue: RelationSelectValue
  setLeadValue: (value: RelationSelectValue) => void
  t: (key: string) => string
  clearable: boolean
}) {
  const [query, setQuery] = useState("")
  const [response, setResponse] = useState<{
    siteId: string
    query: string
    result: Awaited<ReturnType<typeof searchReservationCustomers>>
  }>()
  const result = response?.siteId === siteId && response.query === query ? response.result : undefined

  useEffect(() => {
    if (!siteId || query.length > 200) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const result = await searchReservationCustomers(siteId, query)
        if (current) setResponse({ siteId, query, result })
      } catch {
        if (current) setResponse({ siteId, query, result: { leads: [], error: true } })
      }
    }, query ? 300 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [siteId, query])

  const label = (key: string, fallback: string) => {
    const translated = t(key)
    return !translated || translated === key ? fallback : translated
  }
  const status = query.length > 200
    ? label("reservations.customerSearch.tooLong", "Use at most 200 characters to search.")
    : !siteId || result?.error
      ? label("reservations.customerSearch.unavailable", "Customer search is unavailable. Try again.")
      : !result
        ? label("reservations.customerSearch.loading", "Searching customers…")
        : null

  return <CustomerRelationSelect
    leads={result?.leads ?? []}
    leadValue={leadValue}
    setLeadValue={setLeadValue}
    siteId={siteId}
    t={t}
    clearable={clearable}
    placeholder={label("reservations.placeholder.selectCustomer", "Select customer...")}
    serverFiltered
    onSearchChange={(value) => {
      const next = value.trim()
      if (next === query) return
      setResponse(undefined)
      setQuery(next)
    }}
    allowCreate={Boolean(query && result && !result.error && result.leads.length === 0)}
    emptyMessage={status ?? undefined}
    status={status}
  />
}