'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { isStandaloneWorkspaceScreen } from '../config/routes';
import { ScreenAccessRedirect } from '../components/navigation/ScreenAccessRedirect';
import { LayoutProvider } from '../context/LayoutContext';
import { SiteProvider } from '@/app/context/SiteContext';
import { PermissionProvider } from '@/app/context/PermissionContext';
import { ScreenAccessProvider } from '@/app/context/ScreenAccessContext';
import { WorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot';
import { WidgetProvider } from '../context/WidgetContext';
import { BillingLimitProvider } from '../context/BillingLimitContext';
import { RobotsProvider } from '../context/RobotsContext';
import { TooltipProvider } from '../components/ui/tooltip';
import { SiteCurrencyBootstrap } from '../components/commerce/SiteCurrencyBootstrap';
import { SiteLocaleBootstrap } from '../components/commerce/SiteLocaleBootstrap';
import { useSite } from '@/app/context/SiteContext';
import { WorkspaceSiteSWRScope } from './WorkspaceSiteSWRScope';

function WorkspaceSiteBootstraps() {
  const { currentSite } = useSite()
  return (
    <>
      <SiteCurrencyBootstrap />
      <SiteLocaleBootstrap locale={currentSite?.settings?.default_locale} />
    </>
  )
}

export default function WorkspaceProviders({ children }: { children: React.ReactNode }) {
  const standalone = isStandaloneWorkspaceScreen(usePathname());
  return (
    <LayoutProvider>
      <SiteProvider>
        <WorkspaceSiteSWRScope>
          <WorkspaceSiteBootstraps />
          <WorkspaceAccessSnapshot>
            <PermissionProvider>
              <ScreenAccessProvider>
                {standalone && (
                  <React.Suspense fallback={null}>
                    <ScreenAccessRedirect />
                  </React.Suspense>
                )}
                <RobotsProvider>
                  <WidgetProvider>
                    <BillingLimitProvider>
                      <TooltipProvider>{children}</TooltipProvider>
                    </BillingLimitProvider>
                  </WidgetProvider>
                </RobotsProvider>
              </ScreenAccessProvider>
            </PermissionProvider>
          </WorkspaceAccessSnapshot>
        </WorkspaceSiteSWRScope>
      </SiteProvider>
    </LayoutProvider>
  );
}
