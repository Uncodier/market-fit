import type { ReactNode } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card"
import { Download } from "../ui/icons"
import { Skeleton } from "../ui/skeleton"

export const CREDIT_HISTORY_PAGE_SIZE = 10

export interface CreditTransaction {
  id: string
  site_id: string
  amount: number
  transaction_type: string
  description?: string
  created_at: string
}

export function CreditHistoryCard({ children, onDownload }: { children: ReactNode; onDownload?: () => void }) {
  const { t } = useLocalization()
  return (
    <Card className="border border-black/5 shadow-sm dark:border-white/5">
      <CardHeader className="flex-col gap-3 space-y-0 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div>
          <CardTitle className="text-xl font-semibold">{t('billing.credits.history.title') || 'Credit Usage History'}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('billing.credits.history.desc') || 'View your credit usage and purchase history.'}
          </p>
        </div>
        <Button variant="outline" size="sm" className="shrink-0 self-start sm:self-center" disabled={!onDownload} onClick={onDownload}>
          <Download className="mr-2 h-4 w-4" />
          {t('billing.credits.history.download') || 'Download CSV'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-8 px-4 pb-8 sm:px-8">{children}</CardContent>
    </Card>
  )
}

type CreditHistoryTableProps = { loadingRows: number } | {
  transactions: CreditTransaction[]
  formatDate: (date: string) => string
  getTypeLabel: (type: string) => string
}

export function CreditHistoryTable(props: CreditHistoryTableProps) {
  const { t } = useLocalization()
  const isLoading = 'loadingRows' in props
  return (
    <div>
      {isLoading && <p role="status" className="sr-only">{t('billing.credits.history.loading') || 'Loading credit history...'}</p>}
      <div className="overflow-x-auto rounded-lg border" aria-busy={isLoading}>
        <table className="w-full min-w-[34rem] table-fixed text-sm">
          <colgroup><col className="w-[27%]" /><col className="w-[23%]" /><col /><col className="w-[17%]" /></colgroup>
          <thead>
            <tr className="bg-muted/50">
              <th scope="col" className="px-4 py-3 text-left font-medium">{t('billing.credits.table.date') || 'Date'}</th>
              <th scope="col" className="px-4 py-3 text-left font-medium">{t('billing.credits.table.type') || 'Type'}</th>
              <th scope="col" className="px-4 py-3 text-left font-medium">{t('billing.credits.table.desc') || 'Description'}</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">{t('billing.credits.table.amount') || 'Amount'}</th>
            </tr>
          </thead>
          {isLoading ? (
            <tbody aria-hidden="true" className="divide-y">
              {Array.from({ length: props.loadingRows }, (_, index) => (
                <tr key={index} className="h-[46px]">
                  <td className="px-4 py-3"><Skeleton className="h-4 w-11/12 max-w-32 motion-reduce:animate-none" /></td>
                  <td className="px-4 py-3"><Skeleton className="h-4 w-3/4 max-w-24 motion-reduce:animate-none" /></td>
                  <td className="px-4 py-3"><Skeleton className="h-4 w-4/5 max-w-56 motion-reduce:animate-none" /></td>
                  <td className="px-4 py-3"><Skeleton className="ml-auto h-[22px] w-12 max-w-full rounded-full motion-reduce:animate-none" /></td>
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody className="divide-y">
              {props.transactions.map(transaction => (
                <tr key={transaction.id} className="transition-colors hover:bg-muted/50">
                  <td className="px-4 py-3">{props.formatDate(transaction.created_at)}</td>
                  <td className="break-words px-4 py-3 capitalize">{props.getTypeLabel(transaction.transaction_type)}</td>
                  <td className="break-words px-4 py-3">{transaction.description || '-'}</td>
                  <td className="px-4 py-3 text-right">
                    <Badge className={transaction.amount > 0 ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300' :
                      transaction.amount < 0 ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300' :
                        'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300'}>
                      {transaction.amount > 0 ? '+' : ''}{transaction.amount}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
    </div>
  )
}

export function CreditHistoryChartSkeleton() {
  return <Skeleton aria-hidden="true" className="h-[300px] w-full rounded-lg motion-reduce:animate-none" />
}

export function CreditHistorySkeleton() {
  return <CreditHistoryCard>
    <CreditHistoryChartSkeleton />
    <CreditHistoryTable loadingRows={CREDIT_HISTORY_PAGE_SIZE} />
  </CreditHistoryCard>
}