import { toast } from "sonner"
import { permissionDeniedMessage } from "./error-map"
import { getPermissionStore } from './capabilities'
import { PERMISSION_DENIED_TITLE, VERIFICATION_MESSAGES, type PermissionCommand } from "./types"

const TOAST_ID = "permission-denied"
const DEDUPE_MS = 2000

let lastAt = 0
let lastCommand: PermissionCommand | null = null

function showDenied(command: PermissionCommand, action?: { label: string; onClick: () => void }) {
  if (typeof window === "undefined") return

  const now = Date.now()
  if (!action && lastCommand === command && now - lastAt < DEDUPE_MS) return
  lastAt = now
  lastCommand = command

  toast.error(PERMISSION_DENIED_TITLE, {
    id: TOAST_ID,
    description: permissionDeniedMessage(command),
    action,
  })
}

export function notifyPermissionDenied(command: PermissionCommand) {
  showDenied(command)
}

/** A local guard can be awaiting proof. A rejection from the database is still a denial. */
export function notifyLocalPermissionBlock(command: PermissionCommand) {
  if (typeof window === 'undefined') return
  const snapshot = getPermissionStore()
  const recheck = snapshot.retryCheck
  const action = recheck ? { label: 'Check access', onClick: () => {
    // A toast can outlive the site, actor or failed read for which it was shown.
    if (getPermissionStore() === snapshot) recheck()
  } } : undefined
  if (snapshot.verificationIssue) {
    toast.info(VERIFICATION_MESSAGES[snapshot.verificationIssue], { id: TOAST_ID, action })
  } else {
    showDenied(command, action)
  }
}

export function resetPermissionNotify() {
  lastAt = 0
  lastCommand = null
}
