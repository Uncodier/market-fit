"use client"

import { useSite } from "@/app/context/SiteContext"
import { FileText } from "../ui/icons"
import { Button } from "../ui/button"
import { useState, useEffect } from "react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"
import { EmptyState } from "../ui/empty-state"
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"
import { useTheme } from "@/app/context/ThemeContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { CREDIT_HISTORY_PAGE_SIZE, CreditHistoryCard, CreditHistoryChartSkeleton, CreditHistoryTable, type CreditTransaction } from "./credit-history-layout"

interface CreditUsageHistoryProps {
  className?: string
}

export function CreditUsageHistory({ className }: CreditUsageHistoryProps) {
  const { currentSite } = useSite()
  return <div id="credit-history" className={className}>
    {currentSite?.id && <SiteCreditUsageHistory key={currentSite.id} siteId={currentSite.id} />}
  </div>
}

function SiteCreditUsageHistory({ siteId }: { siteId: string }) {
  const { t, locale } = useLocalization()
  const dateLocale = (locale ?? 'en') === 'en' ? 'en-US' : (locale ?? 'en')
  const { isDarkMode } = useTheme()
  const [isDownloading, setIsDownloading] = useState(false)
  const [transactions, setTransactions] = useState<CreditTransaction[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = CREDIT_HISTORY_PAGE_SIZE

  useEffect(() => {
    let active = true
    async function loadHistory() {
      const from = (currentPage - 1) * itemsPerPage
      try {
        const { data, error, count } = await createClient()
          .from('credit_transactions')
          .select('*', { count: 'exact' })
          .eq('site_id', siteId)
          .order('created_at', { ascending: false })
          .range(from, from + itemsPerPage - 1)

        if (!active) return
        if (error) throw error

        if (count != null) {
          setTotalCount(count)
          const lastPage = Math.max(1, Math.ceil(count / itemsPerPage))
          if (currentPage > lastPage) {
            setCurrentPage(lastPage)
            return
          }
        }
        setTransactions(data ?? [])
      } catch (error) {
        if (!active) return
        console.error("Error loading credit transactions:", error)
        setLoadFailed(true)
      }
      setIsLoading(false)
    }
    void loadHistory()
    return () => { active = false }
  }, [siteId, currentPage, itemsPerPage, retry])

  // Get all data for the chart and CSV (without pagination)
  const [allTransactions, setAllTransactions] = useState<CreditTransaction[]>([])
  const [isLoadingAll, setIsLoadingAll] = useState(true)

  useEffect(() => {
    let active = true
    async function loadAllTransactions() {
      try {
        const supabase = createClient()
        
        const { data, error } = await supabase
          .from('credit_transactions')
          .select('*')
          .eq('site_id', siteId)
          .order('created_at', { ascending: false })
        
        if (active && !error && data) {
          setAllTransactions(data)
        }
      } catch (error) {
        if (active) console.error("Error loading all credit transactions:", error)
      } finally {
        if (active) setIsLoadingAll(false)
      }
    }
    
    void loadAllTransactions()
    return () => { active = false }
  }, [siteId])

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return new Intl.DateTimeFormat(dateLocale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  }

  const getTypeLabel = (type?: string) => {
    switch (type) {
      case 'credit_purchase':
      case 'credits_purchase': return t('billing.payment.type.credits') || 'Credit Purchase'
      case 'subscription': return t('billing.payment.type.subscription') || 'Subscription'
      case 'refund': return t('billing.payment.type.refund') || 'Refund'
      case 'usage': return t('billing.credits.type.usage') || 'Usage'
      case 'purchase': return t('billing.credits.purchase') || 'Purchase'
      case 'credit': return t('billing.payment.type.credit') || 'Credit'
      case 'bonus': return t('billing.credits.type.bonus') || 'Bonus'
      case 'adjustment': return t('billing.credits.type.adjustment') || 'Adjustment'
      case 'initial_allocation': return t('billing.credits.type.initialAllocation') || 'Initial allocation'
      case 'monthly_reset': return t('billing.credits.type.monthlyReset') || 'Monthly reset'
      case 'plan_credit_reset': return t('billing.credits.type.planReset') || 'Plan credit reset'
      case 'plan_credit_expiry': return t('billing.credits.type.planExpiry') || 'Plan credit expiry'
      case 'plan_credit_adjustment': return t('billing.credits.type.planAdjustment') || 'Plan credit adjustment'
      case 'stripe_subscription_invoice': return t('billing.credits.type.subscriptionInvoice') || 'Stripe subscription invoice'
      case 'subscription_renewal_recovery': return t('billing.credits.type.renewalRecovery') || 'Subscription renewal recovery'
      default: return type?.replace(/_/g, ' ') || t('billing.credits.table.unknown') || 'Unknown'
    }
  }
  
  const handleDownloadCSV = () => {
    setIsDownloading(true)
    try {
      if (allTransactions.length === 0) {
        toast.error(t('billing.credits.history.noDownloadData') || 'No data to download')
        return
      }

      // Create CSV header
      const headers = [
        t('billing.credits.table.date') || 'Date',
        t('billing.credits.table.type') || 'Type',
        t('billing.credits.table.amount') || 'Amount',
        t('billing.credits.table.desc') || 'Description'
      ]
      const escapeCSV = (value: string) => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
      
      // Create CSV rows
      const rows = allTransactions.map(transaction => {
        const date = escapeCSV(formatDate(transaction.created_at))
        const type = escapeCSV(getTypeLabel(transaction.transaction_type))
        const amount = transaction.amount || 0
        const description = transaction.description ? `"${transaction.description.replace(/"/g, '""')}"` : ''
        return `${date},${type},${amount},${description}`
      })

      const csvContent = [headers.map(escapeCSV).join(','), ...rows].join('\n')
      
      // Create and trigger download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.setAttribute('href', url)
      const filename = t('billing.credits.history.filename') || 'credit_usage'
      link.setAttribute('download', `${filename}_${siteId}_${new Date().toISOString().split('T')[0]}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      
      toast.success(t('billing.credits.history.downloaded') || 'CSV downloaded successfully')
    } catch (error) {
      console.error('Error downloading CSV:', error)
      toast.error(t('billing.credits.history.downloadError') || 'Failed to download CSV')
    } finally {
      setIsDownloading(false)
    }
  }
  
  // Process data for the chart using all transactions
  // Group by day and sum amounts
  const chartData = [...allTransactions].reverse().reduce<{ date: string; usage: number; added: number }[]>((acc, curr) => {
    const dateStr = new Date(curr.created_at).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' })
    const existing = acc.find(item => item.date === dateStr)
    
    if (existing) {
      if (curr.amount < 0) {
        existing.usage += Math.abs(curr.amount)
      } else {
        existing.added += curr.amount
      }
    } else {
      acc.push({
        date: dateStr,
        usage: curr.amount < 0 ? Math.abs(curr.amount) : 0,
        added: curr.amount > 0 ? curr.amount : 0
      })
    }
    
    return acc
  }, [])

  const totalPages = Math.ceil(totalCount / itemsPerPage)
  const firstEntry = (currentPage - 1) * itemsPerPage + 1
  const lastEntry = Math.min(currentPage * itemsPerPage, totalCount)
  const loadingRows = totalCount > 0 ? Math.max(1, lastEntry - firstEntry + 1) : itemsPerPage

  const handlePageChange = (newPage: number) => {
    if (!isLoading && newPage !== currentPage && newPage >= 1 && newPage <= totalPages) {
      setIsLoading(true)
      setLoadFailed(false)
      setCurrentPage(newPage)
    }
  }

  const handleRetry = () => {
    setIsLoading(true)
    setLoadFailed(false)
    setRetry(attempt => attempt + 1)
  }

  const colors = {
    text: isDarkMode ? "#CBD5E1" : "#9CA3AF",
    grid: isDarkMode ? "rgba(203, 213, 225, 0.2)" : "#f0f0f0",
    tooltipBackground: isDarkMode ? "#1E293B" : "white",
    tooltipBorder: isDarkMode ? "#475569" : "#e5e7eb",
    tooltipText: isDarkMode ? "#F8FAFC" : "#111827",
    usageLine: isDarkMode ? "#F87171" : "#EF4444",
    addedLine: isDarkMode ? "#34D399" : "#10B981"
  }

  if (!isLoading && !loadFailed && transactions.length === 0 && totalCount === 0) {
    return (
      <EmptyState
        icon={<FileText className="h-12 w-12 text-primary" />}
        title={t('billing.credits.history.emptyTitle') || "No credit history"}
        description={t('billing.credits.history.emptyDesc') || "You haven't used or purchased any credits yet."}
        className="h-[600px]"
      />
    )
  }

  return (
    <CreditHistoryCard onDownload={!isDownloading && !isLoadingAll && allTransactions.length > 0 ? handleDownloadCSV : undefined}>
      {isLoadingAll ? <CreditHistoryChartSkeleton /> : chartData.length > 0 && (
        <div className="h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} opacity={isDarkMode ? 0.6 : 1} />
              <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: colors.text }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: colors.text }} />
              <Tooltip
                contentStyle={{ backgroundColor: colors.tooltipBackground, border: `1px solid ${colors.tooltipBorder}`, borderRadius: '0.375rem' }}
                itemStyle={{ color: colors.tooltipText }}
                labelStyle={{ fontWeight: 'bold', color: colors.tooltipText }}
              />
              <Line type="monotone" dataKey="usage" name={t('billing.credits.history.chart.used') || "Credits Used"}
                stroke={colors.usageLine} strokeWidth={2} dot={{ r: 3, fill: colors.usageLine }} />
              <Line type="monotone" dataKey="added" name={t('billing.credits.history.chart.added') || "Credits Added"}
                stroke={colors.addedLine} strokeWidth={2} dot={{ r: 3, fill: colors.addedLine }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {isLoading ? <CreditHistoryTable loadingRows={loadingRows} /> : loadFailed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <p role="alert" className="text-sm text-muted-foreground">
            {t('billing.credits.history.loadError') || 'Failed to load credit history'}
          </p>
          <Button variant="outline" size="sm" onClick={handleRetry}>{t('common.retry') || 'Retry'}</Button>
        </div>
      ) : <CreditHistoryTable {...{ transactions, formatDate, getTypeLabel }} />}

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            {!loadFailed && <>{t('billing.credits.pagination.showing') || 'Showing'} {firstEntry} {t('billing.credits.pagination.to') || 'to'} {lastEntry} {t('billing.credits.pagination.of') || 'of'} {totalCount} {t('billing.credits.pagination.entries') || 'entries'}</>}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => handlePageChange(currentPage - 1)} disabled={currentPage === 1 || isLoading}>
              {t('billing.credits.pagination.prev') || 'Previous'}
            </Button>
            <div className="text-center text-sm font-medium">
              {t('billing.credits.pagination.page') || 'Page'} {currentPage} {t('billing.credits.pagination.ofPage') || 'of'} {totalPages}
            </div>
            <Button variant="outline" size="sm" onClick={() => handlePageChange(currentPage + 1)} disabled={currentPage === totalPages || isLoading}>
              {t('billing.credits.pagination.next') || 'Next'}
            </Button>
          </div>
        </div>
      )}
    </CreditHistoryCard>
  )
}
