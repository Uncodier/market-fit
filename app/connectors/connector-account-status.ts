import type { Connector } from "./types"

export function connectorStatus(connector: Connector) {
  if (connector.revocation_pending) return "revocationPending"
  const status = connector.provider_status.toUpperCase()
  if (["EXPIRED", "FAILED", "REVOKED", "INACTIVE"].includes(status)) return "reconnectRequired"
  if (status !== "ACTIVE" || !connector.verified_at) return "verificationPending"
  return connector.enabled ? "active" : "disabled"
}