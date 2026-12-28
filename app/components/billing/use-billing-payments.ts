"use client"

import { useEffect, useState } from 'react'
import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { useSite } from '@/app/context/SiteContext'
import { createClient } from '@/lib/supabase/client'

export interface PaymentTransaction {
  id: string
  transaction_type: string
  amount: number
  currency?: string
  status: string
  details?: {
    description?: string
    stripe_customer_id?: string
    stripe_invoice_id?: string
    stripe_payment_intent_id?: string
  } | null
  credits?: number
  invoice_url?: string
  created_at: string
}

const outstandingStatuses = ['failed', 'pending']
type View = 'history' | 'outstanding'
type PaymentsRead = { scope: string; rows: PaymentTransaction[]; failed: boolean }

async function readPayments(siteId: string, view: View) {
  const columns = 'id, transaction_type, amount, currency, status, created_at, credits, details'
  let query = createClient().from('payments')
    .select(view === 'history' ? `${columns}, invoice_url` : columns)
    .eq('site_id', siteId)
  if (view === 'outstanding') {
    query = query.in('status', outstandingStatuses).gt('amount', 0).not('details->>stripe_invoice_id', 'is', null)
  }
  const { data, error } = await query.order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as PaymentTransaction[]
}

export function useBillingPayments(view: View) {
  const { currentSite, requestScope } = useSite()
  const permissions = useOptionalPermissions()
  const siteId = currentSite?.id
  const billing = currentSite?.billing
  const canPay = !!siteId && !siteId.startsWith('demo-') && permissions?.siteId === siteId &&
    !permissions.capabilitiesPending && !permissions.verificationIssue &&
    ['owner', 'admin'].includes(permissions.capabilities?.role ?? '')
  const enabled = siteId && (!requestScope || requestScope.siteId === siteId) && (view === 'history' || canPay)
  const scope = enabled ? JSON.stringify([siteId, requestScope?.actorId, view]) : null
  const [result, setResult] = useState<PaymentsRead | null>(null)

  useEffect(() => {
    if (!scope || !siteId) return
    let active = true
    void readPayments(siteId, view).then(rows => {
      if (active) setResult({ scope, rows, failed: false })
    }, () => {
      if (active) setResult({ scope, rows: [], failed: true })
    })
    return () => { active = false }
  }, [scope, siteId, view])

  // This is only a display hint. Stripe verifies the current balance on click.
  function canPayInvoice(payment: PaymentTransaction) {
    const invoice = payment.details?.stripe_invoice_id
    const customer = payment.details?.stripe_customer_id
    return canPay && outstandingStatuses.includes(payment.status) && payment.amount > 0 &&
      typeof invoice === 'string' && /^in_[A-Za-z0-9]+$/.test(invoice) &&
      invoice !== billing?.paid_subscription_invoice_id &&
      (!customer || !billing?.stripe_customer_id || customer === billing.stripe_customer_id)
  }

  const current = result?.scope === scope ? result : null
  return { siteId, scope, payments: current?.rows ?? [], loading: !!scope && !current, failed: current?.failed, canPayInvoice }
}