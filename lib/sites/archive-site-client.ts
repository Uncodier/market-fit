"use client"

import { clearCurrentSiteCookie } from "@/lib/auth/current-site-cookie"
import { postConfirmedSiteAction } from "./confirmed-site-action"

const ARCHIVE_ERROR = "Unable to archive the site. Please try again."

export async function requestSiteArchive(siteId: string, password: string): Promise<void> {
  await postConfirmedSiteAction("/api/sites/archive", { siteId, password }, ARCHIVE_ERROR)
}

export function leaveArchivedSite(siteId: string): void {
  if (typeof window === "undefined") return

  try {
    clearCurrentSiteCookie()
  } catch {
    // Restricted browser storage must not prevent leaving an archived workspace.
  }

  const keys = ["currentSiteId", `site_${siteId}_focusMode`, `site_${siteId}_focus_mode`]
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Continue clearing the other caches and navigating if storage is blocked.
    }
  }

  // A client-router refresh preserves provider state; replace the whole document.
  window.location.replace("/projects")
}