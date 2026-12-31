import { z } from "zod";
import { supportOrderContextSchema, syncQueueContextSchema } from "./support-order-context";

/** Diagnostic metadata only: never include an outbox payload or client recipient. */
export const posSyncErrorReportSchema = z.object({
  siteId: z.string().uuid().regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  ).transform((value) => value.toLowerCase()),
  operation: z.enum([
    "catalog", "orders", "outbox", "checkout", "check_in", "create_lead", "update_order_notes",
  ]),
  error: z.string().trim().min(1).max(2000),
  clientMutationId: z.string().min(1).max(128)
    .regex(/^[\x20-\x7e]+$/).refine((value) => value.trim().length > 0).optional(),
  attempts: z.number().int().min(0).max(1_000_000).optional(),
  source: z.literal("manual").optional(),
  stage: z.enum(["metadata", "download", "save", "counts", "drain", "worker", "prepare", "dispatch"]).optional(),
  queueContext: syncQueueContextSchema.optional(),
  orderContext: supportOrderContextSchema.optional(),
}).strict().refine(({ source, operation, stage, queueContext, clientMutationId }) => {
  if (source === "manual") return !stage && !queueContext;
  if (operation === "catalog" || operation === "orders") {
    return !queueContext && (!stage || stage === "download" || stage === "save" || (operation === "catalog" && stage === "metadata"));
  }
  if (operation === "outbox") return !queueContext && (!stage || ["counts", "drain", "worker"].includes(stage));
  if (stage && stage !== "prepare" && stage !== "dispatch") return false;
  if (!queueContext) return true;
  if (!clientMutationId) return false;
  if (operation === "checkout") return true;
  const { intent, registerSessionId, originLocationId, lineCount, existingOrderId } = queueContext;
  return !intent && !registerSessionId && !originLocationId && lineCount === undefined &&
    (!existingOrderId || operation === "update_order_notes");
}).refine(({ source, operation, orderContext }) => !orderContext || (source === "manual" && (
  operation === "checkout" ? !!orderContext.checkout : operation === "update_order_notes" && !orderContext.checkout
)));

export type PosSyncErrorReport = z.infer<typeof posSyncErrorReportSchema>;