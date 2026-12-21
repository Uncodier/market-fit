import type { PosOutboxRow } from "../local/types";
import type { PosOrderSnapshot } from "../order-snapshot";
import { syncCase } from "../sync-case";
import { QueuedOrderItems } from "./QueuedOrderItems";
import { isPosOrderPaid, posOrderAmountDue } from "../open-orders";
import { useDisplayCurrency } from "@/app/context/DisplayCurrencyContext";

export function paymentSummary(row: PosOutboxRow) {
  const data = row.payload.kind === "checkout" ? row.payload.data : null;
  const payments = Array.isArray(data?.payments) ? data.payments : [];
  const amount = payments.reduce((sum, p) => sum + (Number.isFinite(p?.amount) ? p.amount : NaN), 0);
  return { total: Number.isFinite(amount) ? amount.toFixed(2) : "Unknown",
    methods: [...new Set(payments.map(p => p?.method).filter(Boolean))].join(", ") || data?.paymentMethod };
}

export function CheckoutReferences({ row, title = "Technical details" }: { row: PosOutboxRow; title?: string }) {
  const { checkout, cleared } = syncCase(row);
  const { total, methods } = paymentSummary(row);
  const fields = [
    ["Queue row ID", row.id], ["Client mutation ID", row.clientMutationId],
    ["Existing order ID", checkout?.existingOrderId], ["Result order ID", row.resultOrderId],
    ["Recovery order ID", row.recoveryOrderId], ["Recovery sale ID", row.recoverySaleId],
    ["Queued payment total", checkout && total], ["Payment method", checkout && (methods || "None")],
  ];
  return <details className="text-xs text-muted-foreground">
    <summary className="w-fit cursor-pointer py-1 font-medium">{title}</summary>
    <dl className="space-y-1 break-words py-2">
      {fields.map(([name, value]) => value && <div key={name}><dt className="inline font-medium">{name}: </dt><dd className="inline">{value}</dd></div>)}
    </dl>
    {row.recoveryMessage && <p>{row.recoveryMessage}</p>}
    {!cleared && row.lastError && <p>{row.lastError}</p>}
  </details>;
}

export function PosCheckoutRecoveryDetails({ row, order }: { row: PosOutboxRow; order: PosOrderSnapshot | null }) {
  if (row.payload.kind === "update_order_notes") return <section><h3 className="font-medium">Queued note</h3>
    <p className="whitespace-pre-wrap">{row.payload.data.notes || "(Empty note)"}</p></section>;
  if (row.payload.kind !== "checkout") return null;
  const data = row.payload.data;
  const { total, methods } = paymentSummary(row);
  return <section className="min-w-0 space-y-2 rounded-xl border p-3" aria-label="Queued checkout attempt">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">On this device · {methods || data.intent || "Checkout"}</span>
      {methods && <strong className="tabular-nums">{[order?.currency, total].filter(Boolean).join(" ")}</strong>}
    </div>
    {!!data.lines?.length && <QueuedOrderItems siteId={row.siteId} lines={data.lines} order={order} />}
  </section>;
}

export function ServerOrderDetails({ order }: { order: PosOrderSnapshot }) {
  const { formatPrice } = useDisplayCurrency();
  const due = posOrderAmountDue(order);
  const payments = order.sales?.payments;
  const money = (value: number | null) => value === null ? "Not available" : order.currency
    ? `${order.currency} ${value.toFixed(2)}` : formatPrice(value);
  return <section className="min-w-0 space-y-2 rounded-xl border p-3">
    <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span>Server order</span>
      <span>{order.order_number || order.id}</span></div>
    <h3 className="font-medium">Registered order items</h3>
    {order.sale_order_items.length ? <ul className="space-y-1">
      {order.sale_order_items.map(line => <li key={line.id} className="flex flex-wrap justify-between gap-x-2">
        <span className={line.status === "cancelled" ? "line-through" : undefined}>{line.name}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{Number(line.quantity)} × {money(Number(line.unit_price))}</span>
      </li>)}
    </ul> : <p>No order items available.</p>}
    {order.notes && <div><h3 className="font-medium">Notes</h3><p>{order.notes}</p></div>}
    <dl className="space-y-1 border-t pt-2 text-xs">
      {[["Order status", order.status], ["Payment status", isPosOrderPaid(order) ? "Paid" : due === null ? "Not confirmed" : "Unpaid"],
        ["Registered order total", money(Number(order.total))],
        ["Recorded payments", money(Array.isArray(payments) ? payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) : null)],
        ["Balance due", money(due)]].map(([name, value]) => <div key={name} className="flex flex-wrap justify-between gap-x-2 last:text-sm last:font-semibold">
          <dt>{name}</dt><dd className="tabular-nums">{value}</dd></div>)}
    </dl>
  </section>;
}