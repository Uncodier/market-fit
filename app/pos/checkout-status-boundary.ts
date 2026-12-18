import "server-only";

import { createServiceClient } from "@/lib/supabase/server";
import { requirePosSiteAccess } from "./actions/site-access";
import { inspectPosPayment } from "./payment-recovery-server";
import { statusRequest } from "./checkout-status-input";
import type { PosCheckoutRecovery } from "./checkout-recovery-types";

type StatusResult =
  | { status: 200; body: { data: PosCheckoutRecovery; error?: never } }
  | { status: 400 | 401 | 403 | 500; body: { data?: never; error: string } };

/** Shared security boundary for the action and HTTP read; middleware is not authorization. */
export async function readPosCheckoutStatus(input: unknown): Promise<StatusResult> {
  const parsed = statusRequest.safeParse(input);
  if (!parsed.success) return { status: 400, body: {
    error: "Invalid checkout recovery request. Keep the original operation for review.",
  } };
  try {
    const access = await requirePosSiteAccess(parsed.data.siteId);
    if (access.error || !access.user || !["owner", "admin", "collaborator"].includes(access.role)) {
      return { status: access.error === "Not authenticated" ? 401 : 403, body: { error: "Forbidden checkout recovery." } };
    }
    // Unchanged authorized read-only service access also sees retained receipts after closure.
    const client = await createServiceClient(true, { access: "workspace" });
    const evidence = "admissionOnly" in parsed.data ? { ...parsed.data, payments: [] } : parsed.data;
    return { status: 200, body: { data: await inspectPosPayment(client, evidence, access.user.id) } };
  } catch {
    return { status: 500, body: {
      error: "Unable to verify payment status. No operation was changed. Try again or ask a manager to review it.",
    } };
  }
}