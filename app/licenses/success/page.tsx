import type { Metadata } from 'next'
import { PurchaseReceipt } from './purchase-receipt'
import { readReceipt } from './receipt.server'

export const metadata: Metadata = {
  title: 'License purchase | Makinari', robots: { index: false, follow: false }, referrer: 'no-referrer',
}

export default async function LicenseReceiptPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sku = await readReceipt((await searchParams).receipt)
  return <PurchaseReceipt sku={sku} />
}