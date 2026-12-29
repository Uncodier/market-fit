"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { BarChart, ShoppingCart } from "@/app/components/ui/icons"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { DocumentListHead, DocumentListRow, SourceLabel, StatusDot, documentListShellClassName } from "@/app/components/documents/document-list"
import { Pagination } from "@/app/components/ui/pagination"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { summarizeCatalogSales, type CatalogSalesHistory } from "@/app/catalog/sales-history-types"

type Props = { catalogItemId: string; siteId: string }
type Result = { key: string; data?: CatalogSalesHistory; error?: string }
const PAGE_SIZE = 10
const DAY_MS = 86_400_000

export function CatalogSalesTab(props: Props) {
  // Remount all local data and filters at the tenant/item boundary, before effects run.
  return <SalesHistory key={JSON.stringify([props.siteId, props.catalogItemId])} {...props} />
}

function SalesHistory({ catalogItemId, siteId }: Props) {
  const { locale } = useLocalization()
  const [days, setDays] = useState(30)
  const [currency, setCurrency] = useState("")
  const [source, setSource] = useState("all")
  const [page, setPage] = useState(1)
  const [showSummary, setShowSummary] = useState(false)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const startDate = new Date(Date.parse(today) - (days - 1) * DAY_MS).toISOString().slice(0, 10)
  const params = new URLSearchParams({ siteId, startDate, endDate: today })
  const url = `/api/catalog/${encodeURIComponent(catalogItemId)}/sales?${params}`
  const requestKey = JSON.stringify([url, retry])
  const loading = result?.key !== requestKey
  const data = !loading ? result?.data : undefined
  const error = !loading ? result?.error : undefined

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error || "Unable to load sales history.")
        if (active) setResult({ key: requestKey, data: body as CatalogSalesHistory })
      } catch (cause) {
        if (active) setResult({ key: requestKey, error: cause instanceof Error ? cause.message : "Unable to load sales history." })
      }
    }
    void load()
    return () => { active = false; controller.abort() }
  }, [url, requestKey])

  const currencies = useMemo(() => [...new Set([
    ...(data?.availableCurrencies ?? []), ...(data?.rows.map(row => row.currency) ?? []),
  ])].sort(), [data])
  const selectedCurrency = currencies.includes(currency) ? currency : (currencies[0] ?? "")
  const sources = useMemo(() => [...new Set(data?.rows.map(row => row.source) ?? [])].sort(), [data])
  const selectedSource = source === "all" || sources.includes(source) ? source : "all"
  const rows = useMemo(() => (data?.rows ?? [])
    .filter(row => row.currency === selectedCurrency && (selectedSource === "all" || row.source === selectedSource))
    .sort((a, b) => b.date.localeCompare(a.date)), [data, selectedCurrency, selectedSource])
  const summary = useMemo(() => showSummary ? summarizeCatalogSales(rows) : null, [showSummary, rows])
  const trend = useMemo(() => {
    if (!summary) return []
    const byDay = new Map(summary.trend.map(day => [day.date, day]))
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(Date.parse(startDate) + index * DAY_MS).toISOString().slice(0, 10)
      return byDay.get(date) ?? { date, revenue: 0, units: 0 }
    })
  }, [summary, days, startDate])
  const number = new Intl.NumberFormat(locale)
  const money = (amount: number) => {
    if (!selectedCurrency) return "—"
    if (selectedCurrency === "UNSPECIFIED") return `${number.format(amount)} (currency unspecified)`
    return new Intl.NumberFormat(locale, {
      style: "currency", currency: selectedCurrency, currencyDisplay: "code",
    }).format(amount)
  }
  const dateLabel = (date: string) => new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(new Date(date))
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visibleRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  return (
    <section id="catalog-sales-history" tabIndex={-1} aria-label="Sales history"
      className="min-w-0 scroll-mt-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] space-y-3 focus:outline-none">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xs font-medium uppercase tracking-wider text-muted-foreground">Sales</h2>
        <div role="group" aria-label="Period" className="flex rounded-full bg-muted/50 p-0.5">
          {[30, 90, 365].map(value => (
            <Button key={value} size="sm" variant="ghost" className="h-7 px-2.5 text-xs aria-pressed:bg-background aria-pressed:shadow-sm"
              aria-pressed={days === value} onClick={() => { setDays(value); setPage(1) }}>
              {value} days
            </Button>
          ))}
        </div>
        {currencies.length > 1 && (
          <Select value={selectedCurrency} onValueChange={value => { setCurrency(value); setPage(1) }}>
            <SelectTrigger className="h-8 w-24 text-xs" aria-label="Currency"><SelectValue /></SelectTrigger>
            <SelectContent>{currencies.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {sources.length > 1 && (
          <Select value={selectedSource} onValueChange={value => { setSource(value); setPage(1) }}>
            <SelectTrigger className="h-8 w-32 text-xs" aria-label="Source"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sources</SelectItem>
              {sources.filter(Boolean).map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {!!rows.length && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" aria-expanded={showSummary}
          onClick={() => setShowSummary(value => !value)}><BarChart size={15} />Summary</Button>}
      </div>

      {loading ? (
        <div role="status" aria-label="Loading sales history" className={documentListShellClassName("divide-y")}>
          {Array.from({ length: 5 }, (_, index) => <div key={index} className="flex justify-between gap-4 p-4">
            <Skeleton className="h-5 w-44" /><Skeleton className="h-5 w-20" /><Skeleton className="h-5 w-24" />
          </div>)}
        </div>
      ) : error ? (
        <div className={documentListShellClassName("flex flex-wrap items-center justify-between gap-3 p-4")}>
          <div role="alert" className="text-sm">
            <p className="font-medium">Unable to load sales history</p>
            <p className="text-muted-foreground">{error}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>Retry</Button>
        </div>
      ) : !rows.length ? (
        <EmptyCard variant="fancy" icon={<ShoppingCart />} title="No sales found"
          description="No eligible sales match this period, currency and source. Try another filter or a longer period." />
      ) : (
        <>
          {summary && (
            <div className="space-y-4 rounded-xl border border-border/70 p-4">
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-4">
                {[
                  ["Item revenue", money(summary.revenue)], ["Units sold", number.format(summary.units)],
                  ["Orders", number.format(summary.orders)], ["Average item price", money(summary.averagePrice)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-muted-foreground">{label}</dt>
                    <dd className="mt-2 break-words text-xl font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              <div role="img" aria-label={`Daily item revenue trend in ${selectedCurrency}`} className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend} margin={{ top: 10, right: 10, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="date" tickFormatter={dateLabel} minTickGap={45} />
                    <YAxis tickFormatter={value => number.format(Number(value))} />
                    <Tooltip labelFormatter={value => dateLabel(String(value))}
                      formatter={value => [money(Number(value)), "Item revenue"]} />
                    <Area type="linear" dataKey="revenue" stroke="hsl(var(--primary))"
                      fill="hsl(var(--primary))" fillOpacity={0.12} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-muted-foreground">
                {dateLabel(startDate)} – {dateLabel(today)} (UTC). Paid and completed sales for this item and its direct variants.
                Sale dates fall back to creation dates. Currencies are never combined.
              </p>
              <p className="text-xs text-muted-foreground">
                Item revenue is the stored item subtotal: it includes line discounts, but not order-wide discounts,
                tax, shipping or refund allocations. It is not net collected cash.
              </p>
            </div>
          )}
          <div className={documentListShellClassName()}>
            <Table aria-label="Sales history" className="md:min-w-[560px] max-md:[&_td]:px-2 max-md:[&_th]:px-2">
              <TableHeader><TableRow className="hover:bg-transparent">
                <DocumentListHead className="w-[46%] md:w-[31%]">Order / item</DocumentListHead>
                <DocumentListHead className="hidden w-[20%] md:table-cell">Date (UTC)</DocumentListHead>
                <DocumentListHead className="hidden w-[17%] md:table-cell">Status</DocumentListHead>
                <DocumentListHead align="right" className="w-[15%] md:w-[10%]">Qty</DocumentListHead>
                <DocumentListHead align="right" className="w-[39%] md:w-[22%]">Item revenue</DocumentListHead>
              </TableRow></TableHeader>
              <TableBody>{visibleRows.map(row => (
                <DocumentListRow key={row.id} className="cursor-default">
                  <TableCell className="py-3">
                    <Link href={`/orders/${encodeURIComponent(row.orderId)}`} className="block truncate font-medium hover:underline">
                      {row.orderNumber || row.orderId}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground" title={row.itemName}>{row.itemName}</p>
                    <p className="mt-1 text-xs text-muted-foreground md:hidden">
                      <time dateTime={row.date}>{dateLabel(row.date)}</time>{row.source && ` · ${row.source}`}
                    </p>
                  </TableCell>
                  <TableCell className="hidden py-3 md:table-cell">
                    <time className="block" dateTime={row.date}>{dateLabel(row.date)}</time>
                    {row.source && <SourceLabel source={row.source} label={row.source} />}
                  </TableCell>
                  <TableCell className="hidden py-3 capitalize md:table-cell"><StatusDot status={row.status} label={row.status} /></TableCell>
                  <TableCell className="py-3 text-right tabular-nums">{number.format(row.quantity)}</TableCell>
                  <TableCell className="break-words py-3 text-right font-medium tabular-nums">
                    {money(row.revenue)}
                    <div className="mt-1 capitalize md:hidden"><StatusDot status={row.status} label={row.status} /></div>
                  </TableCell>
                </DocumentListRow>
              ))}</TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-3">
              <p className="text-xs text-muted-foreground" aria-live="polite">
                Page {number.format(currentPage)} of {number.format(pageCount)} · {number.format(rows.length)} items
              </p>
              {pageCount > 1 && <nav aria-label="Sales pages" className="max-w-full overflow-x-auto">
                <Pagination currentPage={currentPage} totalPages={pageCount} onPageChange={setPage} maxVisiblePages={5} />
              </nav>}
            </div>
          </div>
        </>
      )}
    </section>
  )
}