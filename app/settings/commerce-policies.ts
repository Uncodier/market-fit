import { z } from "zod"

export const policyOptions = {
  stock_shortage_policy: ["allow", "warn", "block"],
  default_availability_mode: ["manual", "inventory", "always"],
  decrement_stock_on: ["ship", "order_complete", "never"],
} as const

export const commercePolicies = z.object({
  stock_shortage_policy: z.enum(policyOptions.stock_shortage_policy),
  default_availability_mode: z.enum(policyOptions.default_availability_mode),
  decrement_stock_on: z.enum(policyOptions.decrement_stock_on),
})

export type CommercePolicies = z.infer<typeof commercePolicies>

export function readPolicies(value: Record<string, unknown>): CommercePolicies {
  return commercePolicies.parse({
    stock_shortage_policy: value.stock_shortage_policy ?? "allow",
    default_availability_mode: value.default_availability_mode ?? "manual",
    decrement_stock_on: value.decrement_stock_on ?? "ship",
  })
}