import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"

export function usePayablePermission(siteId: string, command: "insert" | "update") {
  const permissions = useOptionalPermissions()
  const screen = useOptionalScreenAccess()
  return Boolean(!siteId.startsWith("demo-") && permissions?.siteId === siteId &&
    permissions?.capabilities && permissions.can(command) && screen?.isReady && screen.canAccessNavKey("transactions"))
}

export function notifyPayablesChanged(siteId: string) {
  window.dispatchEvent(new CustomEvent("expense:payables-changed", { detail: { siteId } }))
}