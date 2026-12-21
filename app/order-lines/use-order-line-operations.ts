"use client"

import { useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { siteMembersService } from "@/app/services/site-members-service"
import {
  advanceOperationalOrderLines,
  assignOperationalOrderLines,
  updateOperationalOrderLineStatus,
} from "./actions"
import { orderLineStatusLabel, type OrderLineActionStatus } from "./status"
import type { OrderLineRow } from "./types"

interface AuthUser {
  id: string
  email?: string | null
  user_metadata?: {
    name?: string
    full_name?: string
  }
}

interface UseOrderLineOperationsOptions {
  siteId?: string
  user?: AuthUser | null
  refresh: () => Promise<unknown>
  t: (key: string, params?: Record<string, string | number>) => string
}

function operationErrorKey(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback
  if (/Collect payment|requires full payment/.test(error.message)) return "orderLines.error.paymentRequired"
  if (error.message === "Unable to verify order payment.") return "orderLines.error.verifyPayment"
  if (/Insufficient permissions|Restricted members|Authentication required/.test(error.message)) return "orderLines.error.forbidden"
  if (/changed before|next status|not found/.test(error.message)) return "orderLines.error.changed"
  return fallback
}

export function useOrderLineOperations({
  siteId,
  refresh,
  t,
}: UseOrderLineOperationsOptions) {
  const [updatingLineId, setUpdatingLineId] = useState<string | null>(null)
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null)
  const { data: listedAssignees } = useSWR(
    siteId ? ["order-line-assignees", siteId] : null,
    () => siteMembersService.getAssigneeOptions(siteId!),
  )
  const assignees = listedAssignees || []
  const busy = Boolean(updatingLineId || updatingOrderId)

  const updateStatus = async (
    line: OrderLineRow,
    status: OrderLineActionStatus,
  ) => {
    if (!siteId || busy) return
    setUpdatingLineId(line.id)
    try {
      const result = await updateOperationalOrderLineStatus(
        siteId,
        line.id,
        status,
      )
      if (result.error) throw new Error(result.error)
      toast.success(t("orderLines.actions.marked", {
        item: line.name, status: orderLineStatusLabel(status, t).toLowerCase(),
      }))
    } catch (error) {
      toast.error(t(operationErrorKey(error, "orderLines.error.updateFailed")))
    } finally {
      setUpdatingLineId(null)
      void refresh()
    }
  }

  const advanceOrder = async (lines: OrderLineRow[]) => {
    if (!siteId || busy || lines.length === 0) return
    setUpdatingOrderId(lines[0].order.id)
    try {
      const result = await advanceOperationalOrderLines(
        siteId,
        lines.map((line) => line.id),
      )
      if (result.error) throw new Error(result.error)
      toast.success(
        `${result.count || 0} ${t(result.count === 1 ? "orderLines.bulk.lineAdvanced" : "orderLines.bulk.linesAdvanced")}`,
      )
    } catch (error) {
      toast.error(t(operationErrorKey(error, "orderLines.bulk.updateFailed")))
    } finally {
      setUpdatingOrderId(null)
      void refresh()
    }
  }

  const assignLines = async (
    lines: OrderLineRow[],
    assigneeId: string | null,
  ) => {
    if (!siteId || busy || lines.length === 0) return
    const isBulk = lines.length > 1
    if (isBulk) setUpdatingOrderId(lines[0].order.id)
    else setUpdatingLineId(lines[0].id)

    try {
      const result = await assignOperationalOrderLines(
        siteId,
        lines.map((line) => line.id),
        assigneeId,
      )
      if (result.error) throw new Error(result.error)
      toast.success(
        assigneeId
          ? t("orderLines.assignee.assigned")
          : t("orderLines.assignee.unassignedSuccess"),
      )
    } catch (error) {
      toast.error(t(operationErrorKey(error, "orderLines.assignee.updateFailed")))
    } finally {
      if (isBulk) setUpdatingOrderId(null)
      else setUpdatingLineId(null)
      void refresh()
    }
  }

  return {
    assignees,
    updatingLineId,
    updatingOrderId,
    updateStatus,
    advanceOrder,
    assignLines,
  }
}
