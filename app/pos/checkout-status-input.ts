import { z } from "zod";

const identity = { siteId: z.string().uuid(), clientMutationId: z.string().min(1).max(128) };
export const receiptStatusRequest = z.object({
  ...identity,
  existingOrderId: z.string().uuid().optional(), registerSessionId: z.string().uuid().optional(),
  payments: z.array(z.object({
    paymentId: z.string().uuid(), method: z.string().min(1).max(30),
    amount: z.number().finite().positive().max(999999999),
    tendered: z.number().finite().nonnegative().optional(), change: z.number().finite().nonnegative().optional(),
  }).strict()).max(50).refine(rows => new Set(rows.map(p => p.paymentId)).size === rows.length),
}).strict();

// Older devices may lack stable receipt IDs. A durable, actor-bound attempt can
// still establish a terminal outcome, but its absence must never authorize replay.
export const statusRequest = z.union([receiptStatusRequest, z.object({ ...identity, admissionOnly: z.literal(true) }).strict()]);