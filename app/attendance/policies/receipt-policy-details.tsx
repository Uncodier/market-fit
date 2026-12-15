'use client'

import type { AttendanceReceipt } from '../clock-contract'
import { useClockText } from '@/app/clock/clock-presentation'

export function ReceiptPolicyDetails({ receipt }: { receipt: AttendanceReceipt }) {
  const { text } = useClockText()
  if (receipt.channel === 'remote_web') return <p className="text-xs text-muted-foreground">{text('remoteReceipt')}</p>
  if (!receipt.scanLocationId || receipt.scanLocationId === receipt.locationId) return null
  return <details className="break-words text-xs text-muted-foreground">
    <summary className="cursor-pointer">{text('rotatingReceipt')}</summary>
    <p className="mt-1">{text('entryBranch', { id: receipt.locationId })}</p>
    <p>{text('scannedBranch', { id: receipt.scanLocationId })}</p>
  </details>
}
