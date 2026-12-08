import { FinanceReportsClient } from "./components/FinanceReportsClient"
import { FinanceSkeleton } from './components/finance-skeleton'
import { Suspense } from 'react'

export default function FinancePage() {
  return (
    <Suspense fallback={<FinanceSkeleton toolbar />}><FinanceReportsClient /></Suspense>
  )
}
