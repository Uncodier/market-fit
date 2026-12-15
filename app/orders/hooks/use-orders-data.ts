"use client"

import { useRef, useState } from "react"
import useSWR, { unstable_serialize, useSWRConfig } from "swr"
import { listOrders, updateOrderStatus } from "../actions"
import type { OrderParams } from "../types"

type ConfirmedStatus = { status: string; updated_at: string }
type OrdersData = Awaited<ReturnType<typeof listOrders>> & { confirmedStatuses?: Record<string, ConfirmedStatus> }
type Move = { scope: string; orderId: string; status: string }

function timestampMicros(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? ""
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6))
}

function reconcileStatuses(fresh: OrdersData, confirmed: OrdersData["confirmedStatuses"]): OrdersData {
  if (!confirmed) return fresh
  const outstanding: Record<string, ConfirmedStatus> = {}
  const data = fresh.data.map(order => {
    const saved = confirmed[order.id]
    if (!saved || order.status === saved.status || timestampMicros(order.updated_at) > timestampMicros(saved.updated_at)) {
      return order
    }
    // A lagging list may still contain the pre-write row. Keep only its confirmed
    // status; membership, line items and all other list fields come from this read.
    outstanding[order.id] = saved
    return { ...order, status: saved.status }
  })
  return Object.keys(outstanding).length ? { ...fresh, data, confirmedStatuses: outstanding } : fresh
}

export function useOrdersData(params: OrderParams | null) {
  const { cache, mutate } = useSWRConfig()
  const writeQueue = useRef<Promise<unknown> | null>(null)
  const [pending, setPending] = useState<Move[]>([])
  const key = params ? { resource: "orders", ...params } : null
  const scope = unstable_serialize(key)
  const state = useSWR<OrdersData>(
    key,
    async ({ resource, ...request }: OrderParams & { resource: string }) => {
      void resource
      const result = await listOrders(request, { fresh: true })
      if (result.error) throw new Error(result.error)
      const current: OrdersData | undefined = cache.get(scope)?.data
      return reconcileStatuses(result, current?.confirmedStatuses)
    },
    { shouldRetryOnError: (error: Error) => !["Forbidden", "Not authenticated"].includes(error.message) },
  )

  const changeStatus = async (orderId: string, status: string) => {
    if (!params) throw new Error("No active order scope")
    if (!state.data) throw new Error("Orders are not loaded")
    const move = { scope, orderId, status }
    setPending(moves => [...moves, move])
    // Serialize writes to the shared list, not their on-screen feedback. SWR's
    // mutation window still fences off reads started before or during each save.
    const write = () => mutate<OrdersData>(key, async (current) => {
      const result = await updateOrderStatus(params.siteId, orderId, status)
      if (result.error) throw new Error(result.error)
      const saved = result.data
      if (!saved || saved.id !== orderId || saved.site_id !== params.siteId || saved.status !== status) {
        throw new Error("Order status could not be confirmed")
      }
      if (!current) return current
      return {
        ...current,
        data: current.data.map(order => order.id === orderId ? { ...order, ...saved } : order),
        confirmedStatuses: { ...current.confirmedStatuses, [orderId]: { status, updated_at: saved.updated_at } },
      }
    }, { revalidate: true })
    const operation = writeQueue.current
      ? writeQueue.current.catch(() => undefined).then(write)
      : write()
    writeQueue.current = operation
    try {
      await operation
    } finally {
      if (writeQueue.current === operation) writeQueue.current = null
      setPending(moves => moves.filter(other => other !== move))
    }
  }

  const statuses = new Map<string, string>()
  for (const move of pending) if (move.scope === scope) statuses.set(move.orderId, move.status)
  const data = state.data && statuses.size ? {
    ...state.data,
    data: state.data.data.map(order => {
      const status = statuses.get(order.id)
      return status === undefined ? order : { ...order, status }
    }),
  } : state.data
  return { ...state, data, changeStatus }
}