"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { availableDraftReplacement } from "../draft-replacement";
import { getServerIdForLocal, listOutbox } from "../local/outbox";
import { readPosLocalWithDeadline } from "../local/read-deadline";
import { canStartPosRemoteRequest, requirePosRemotePermission } from "../local/remote-permission";
import type { PosOutboxRow } from "../local/types";
import type { usePosCart } from "./use-pos-cart";

/** Review owns the fresh server rejection and consent. No receipt is submitted here. */
export function useRecoveredDraftPayment({ siteId, userId, ready, cartApi, initiateCheckout }: {
  siteId?: string; userId?: string; ready: boolean; initiateCheckout: () => void;
  cartApi: Pick<ReturnType<typeof usePosCart>, "activeOrderId" | "rejectedDraftId" | "selectRejectedDraft" |
    "promoCode" | "validatePromotion" | "appliedPromo">;
}) {
  const [target, setTarget] = useState<{ id: string; permission: ReturnType<typeof requirePosRemotePermission> }>();
  const scope = useRef({ siteId, userId, active: false });
  const { activeOrderId, rejectedDraftId, selectRejectedDraft } = cartApi;
  useLayoutEffect(() => {
    const current = { siteId, userId, active: true };
    scope.current = current;
    return () => { current.active = false; };
  }, [siteId, userId, ready, activeOrderId, rejectedDraftId]);
  useEffect(() => {
    if (!target) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setTarget(undefined);
      if (!ready || activeOrderId !== "new" || rejectedDraftId !== target.id || target.permission.siteId !== siteId ||
        target.permission.userId !== userId || !canStartPosRemoteRequest(target.permission)) return;
      if (cartApi.promoCode && !cartApi.appliedPromo) cartApi.validatePromotion();
      initiateCheckout();
    });
    return () => { active = false; };
  }, [target, siteId, userId, ready, activeOrderId, rejectedDraftId, cartApi, initiateCheckout]);

  return async (row: PosOutboxRow, isCurrent: () => boolean) => {
    const current = scope.current;
    if (!ready || !siteId || !userId || current.siteId !== siteId || current.userId !== userId || rejectedDraftId === row.clientMutationId ||
      !current.active || !isCurrent() || !availableDraftReplacement([row], siteId, userId, row.clientMutationId)) return false;
    const permission = requirePosRemotePermission(siteId);
    if (permission.siteId !== siteId || permission.userId !== userId || !["owner", "admin", "collaborator"].includes(permission.role)) return false;
    const [rows, mapped] = await readPosLocalWithDeadline(() => Promise.all([
      listOutbox(siteId), getServerIdForLocal(`local_${row.clientMutationId}`),
    ]));
    const original = availableDraftReplacement(rows, siteId, userId, row.clientMutationId);
    if (mapped || original?.id !== row.id || original.payload.kind !== "checkout" ||
      JSON.stringify(original.payload) !== JSON.stringify(row.payload) || !current.active || !isCurrent() ||
      !canStartPosRemoteRequest(permission) || !selectRejectedDraft(original.payload.data)) return false;
    current.active = false;
    setTarget({ id: row.clientMutationId, permission });
    return true;
  };
}