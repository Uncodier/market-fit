"use client"

import { lazy, Suspense, useEffect } from "react"
import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import {
  shouldUseLayout,
  shouldWrapNoLayoutContentInMain,
} from "./config/routes"
import DemoBanner from "./components/DemoBanner"
import VersionCheck from "./components/VersionCheck"
import { rememberInternalPath } from "./documents/internal-back"
import { GuidedTour } from "./components/onboarding/GuidedTour"
import { PrivateTypography } from "./components/PrivateTypography"
import { WorkspaceLocaleFrame, WorkspaceShellFallback } from './components/navigation/WorkspaceShellFallback'
import { LocalePendingFrame } from './components/locale/LocalePendingFrame'

// React Suspense retains SSR and route-scoped loading without next/dynamic's
// stale development react-loadable preloads for this shared workspace shell.
const LayoutClient = lazy(() => import("./layout-client"))
const ViewOnlyBanner = dynamic(
  () => import("./components/permissions/ViewOnlyBanner"),
  { ssr: false }
)

export default function ClientWrapper({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const useLayout = shouldUseLayout(pathname)
  const wrapContentInMain = shouldWrapNoLayoutContentInMain(pathname)

  useEffect(() => {
    rememberInternalPath(pathname)
  }, [pathname])

  // Account licenses and the public receipt must work without a selected site or a tour.
  if (pathname === '/licenses' || pathname === '/licenses/success' || pathname.startsWith('/buy/')) return <>{children}</>

  if (useLayout) {
    return (
      <PrivateTypography pathname={pathname}>
        <LocalePendingFrame fallback={<WorkspaceLocaleFrame />}>
          <Suspense fallback={<WorkspaceShellFallback />}>
            <LayoutClient>
              {children}
              <DemoBanner />
              <ViewOnlyBanner />
              <VersionCheck />
            </LayoutClient>
          </Suspense>
        </LocalePendingFrame>
      </PrivateTypography>
    )
  }

  return (
    <PrivateTypography pathname={pathname}>
      <LocalePendingFrame>
        <GuidedTour />
        {wrapContentInMain ? <main>{children}</main> : children}
        <DemoBanner />
        <VersionCheck />
      </LocalePendingFrame>
    </PrivateTypography>
  )
}
