'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { ThemeProvider } from '../context/ThemeContext';
import { TooltipProvider } from '../components/ui/tooltip';
import { AuthProvider } from '../components/auth/auth-provider';
import { AccountLocalizationProvider } from './AccountLocalizationProvider';
import { DisplayCurrencyProvider } from '../context/DisplayCurrencyContext';
import { SWRProvider } from './swr-provider';
import { shouldUseWorkspaceProviders } from '../config/routes';

const WorkspaceProviders = dynamic(() => import('./WorkspaceProviders'), {
  ssr: true,
});

interface ProvidersProps {
  children: React.ReactNode;
  country?: string;
}

export default function Providers({ children, country }: ProvidersProps) {
  const pathname = usePathname() || '/';
  const useWorkspace = shouldUseWorkspaceProviders(pathname);

  // The receipt is public and contains no account UI. Do not initialize Supabase Auth or chat identity here.
  if (pathname === '/licenses/success' || pathname.startsWith('/buy/')) return <>{children}</>;

  return (
    <SWRProvider>
    <AuthProvider>
      <ThemeProvider>
        <AccountLocalizationProvider workspace={useWorkspace}>
          <DisplayCurrencyProvider initialCountry={country}>
            {useWorkspace ? (
              <WorkspaceProviders>
                {children}
              </WorkspaceProviders>
            ) : (
              <TooltipProvider>
                {children}
              </TooltipProvider>
            )}
          </DisplayCurrencyProvider>
        </AccountLocalizationProvider>
      </ThemeProvider>
    </AuthProvider>
    </SWRProvider>
  );
}
