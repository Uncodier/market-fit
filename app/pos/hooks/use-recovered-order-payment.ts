"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { posOrderAmountDue } from "../open-orders";
import { posOrderVersion } from "../order-version";
import type { PosOrderSnapshot } from "../order-snapshot";
import type { ReplacementPayment } from "../replacement-payment";
import { requirePosRemotePermission, canStartPosRemoteRequest } from "../local/remote-permission";
import { resolvePendingOrder } from "../local/resolve-pending-order";
import { readPosLocalWithDeadline } from "../local/read-deadline";

/** Open the normal payment flow only after the refreshed order has rendered. */
export function useRecoveredOrderPayment({ siteId, userId, activeOrderId, orderVersion, amountDue, ready, selectReviewedOrder, initiateCheckout }: {
  siteId?: string;
  userId?: string;
  activeOrderId: string;
  orderVersion?: string;
  amountDue: number;
  ready: boolean;
  selectReviewedOrder: (order: PosOrderSnapshot) => boolean;
  initiateCheckout: () => void;
}) {
  const [target, setTarget] = useState<{ orderId: string; version: string; due: number; permission: ReturnType<typeof requirePosRemotePermission> } | null>(null);
  const scope = useRef({ siteId, userId, active: true });
  useLayoutEffect(() => {
    const session = { siteId, userId, active: true };
    scope.current = session;
    return () => { session.active = false; };
  }, [siteId, userId, activeOrderId, orderVersion, ready]);
  useEffect(() => {
    if (!target) return;
    let active = true;
    // Wait for the committed selection; a superseding render cancels this callback.
    queueMicrotask(() => {
      if (!active) return;
      setTarget(null);
      if (!ready || target.orderId !== activeOrderId || target.version !== orderVersion ||
        target.permission.siteId !== siteId || target.permission.userId !== userId) return;
      if (!canStartPosRemoteRequest(target.permission)) {
        toast.error("Verify POS access before opening the payment form.");
      } else if (!Number.isFinite(amountDue) || Math.abs(target.due - amountDue) > 0.009) {
        toast.error("The restored cart does not match the reviewed balance. Check prices, taxes and payments before collecting.");
      } else initiateCheckout();
    });
    return () => { active = false; };
  }, [target, siteId, userId, activeOrderId, orderVersion, amountDue, ready, initiateCheckout]);
  return async ({ row, order }: ReplacementPayment, isReviewOpen: () => boolean) => {
    const session = scope.current;
    const due = posOrderAmountDue(order);
    if (due === null || due <= 0.009 || !ready || !siteId || row.payload.kind !== "checkout" || row.siteId !== siteId || order.site_id !== siteId ||
      session.siteId !== siteId || session.userId !== userId || row.payload.data.userId !== userId) return false;
    const permission = requirePosRemotePermission(siteId);
    const isCurrent = () => session.active && isReviewOpen() && canStartPosRemoteRequest(permission);
    if (permission.userId !== userId || !["owner", "admin", "collaborator"].includes(permission.role) || !isCurrent()) return false;
    await readPosLocalWithDeadline(() => resolvePendingOrder(siteId, order.id, isCurrent, row));
    if (!isCurrent() || !selectReviewedOrder(order)) return false;
    setTarget({ orderId: order.id, version: posOrderVersion(order), due, permission });
    return true;
  };
}