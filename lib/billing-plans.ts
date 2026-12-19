export type BillingPlan = "engine" | "foundry" | "enterprise"

/** Ordinary site Stripe plans only. Email licenses are never subscription metadata. */
export function normalizeBillingPlan(value: unknown): BillingPlan | null {
  if (typeof value !== "string") return null
  switch (value.trim().toLowerCase()) {
    case "starter":
    case "engine":
      return "engine"
    case "startup":
    case "foundry":
      return "foundry"
    case "enterprise":
      return "enterprise"
    default:
      return null
  }
}