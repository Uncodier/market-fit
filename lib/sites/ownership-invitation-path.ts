const uuid = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'
const invitationPath = new RegExp(`^/auth/ownership-invitation\\?invitationId=${uuid}$`)

export function ownershipInvitationPath(id: string) {
  return `/auth/ownership-invitation?invitationId=${encodeURIComponent(id)}`
}

export function isOwnershipInvitationPath(path: string): boolean {
  return invitationPath.test(path)
}

// Some Auth email templates wrap RedirectTo in the confirmation page. Only
// carry forward an exact, same-origin invitation path, never the raw URL.
export function ownershipReturnPath(raw: string | null, origin: string): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw, origin)
    const path = url.pathname + url.search
    return url.origin === origin && !url.hash && isOwnershipInvitationPath(path) ? path : null
  } catch {
    return null
  }
}