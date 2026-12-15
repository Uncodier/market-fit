"use client"

import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { useLocalization } from "@/app/context/LocalizationContext"
import { formatCurrency } from "@/app/lib/formatters"
import type { PayableAccount } from "../summary"

/** Link to the authoritative source; reading this list never initiates a payment. */
export function ObligationDetails({ account, label }: { account: PayableAccount; label: string }) {
  const { t, locale } = useLocalization()
  if (!account.obligations?.length) return <span>{label}</span>
  return <details onClick={event => event.stopPropagation()}>
    <summary className="cursor-pointer text-sm font-medium">{label}</summary>
    <ul className="mt-2 space-y-2 text-left text-sm">
      {account.obligations.map(item => (
        <li key={`${item.source}:${item.id}`}>
          <NavigationLink href={item.href}
            className="text-primary underline underline-offset-2">
            {t(`operations.payables.source.${item.source}`)}{item.title ? `: ${item.title}` : ""}
          </NavigationLink>
          <div className="text-xs text-muted-foreground">
            {item.currency === "Unknown" ? t("operations.payables.unknownCurrency", { amount: item.amountDue.toLocaleString(locale) }) : formatCurrency(item.amountDue, item.currency)}
            {" · "}{item.dueDate ?? t("operations.payables.noDueDate")}
          </div>
        </li>
      ))}
    </ul>
  </details>
}