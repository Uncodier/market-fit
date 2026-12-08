"use client";

import { NavigationLink } from "@/app/components/navigation/NavigationLink";
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext";
import { useState, useEffect, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSimpleRefreshPrevention } from "@/app/hooks/use-prevent-refresh";
import { useSite } from "@/app/context/SiteContext";
import { StickyHeader } from "@/app/components/ui/sticky-header";
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles";
import {
  ResponsiveTabsList,
} from "@/app/components/ui/responsive-tabs-list";
import { Tabs } from "@/app/components/ui/tabs";
import { SiteForm } from "@/app/components/settings/site-form";
import { type SiteFormValues } from "@/app/components/settings/form-schema";
import { adaptSiteToForm } from "@/app/components/settings/data-adapter";
import {
  handleSaveGeneral,
  handleSaveCompany,
  handleSaveBranding,
  handleSaveMarketing,
  handleSaveCustomerJourney,
  handleSaveSocial,
  handleSaveChannels,
  handleSaveActivities,
  handleSaveShop,
  handleSavePrinters,
} from "@/app/components/settings/save-handlers";
import { QuickNav } from "@/app/components/ui/quick-nav";
import { useLocalization } from "@/app/context/LocalizationContext";
import dynamic from "next/dynamic";
import { ProcurementPage } from "@/app/purchases/procurement/components/procurement-page";
import { reportBody } from '@/app/finance/components/report-layout';
import { PayrollPanelSkeleton } from '@/app/payroll/skeletons';
import { SettingsFormSkeleton } from "./settings-form-skeleton";
import { Skeleton } from '@/app/components/ui/skeleton';
import { getSettingsTabs, resolveSettingsSegment } from "./settings-navigation";
import { useSettingsQuickNav } from "./use-settings-quick-nav";
import { getPayrollContext, payrollSettingsHref, payrollAccountingSettingsHref } from "@/app/payroll/access";
import { getDemoSiteId } from '@/lib/demo-utils';
import { isWorkforceDemoSite } from '@/lib/demo-data/workforce';

function LedgerPanelLoading() {
  const { t } = useLocalization();
  return <PayrollPanelSkeleton view="ledger" label={t('workforce.payroll.accountingLoading')} />;
}

const LedgerSettings = dynamic(() => import("@/app/payroll/settings/ledger-settings").then(module => module.LedgerSettings), {
  loading: () => <LedgerPanelLoading />,
});

const PayrollSettings = dynamic(() => import("@/app/payroll/settings/payroll-settings").then(module => module.PayrollSettings), {
  loading: () => <SettingsFormSkeleton segment="payroll" />,
});

const AttendanceSettings = dynamic(() => import("@/app/attendance/settings/attendance-settings").then(module => module.AttendanceSettings), {
  loading: () => <SettingsFormSkeleton segment="attendance" />,
});

export default function SettingsPage() {
  const site = useSite();
  const searchParams = useSearchParams();
  const [navigation, setNavigation] = useState(() => ({
    searchParams,
    segment: resolveSettingsSegment(searchParams.get("tab") || searchParams.get("segment")) || "general",
  }));
  // Apply new URL selections without resetting manually selected tabs on rerenders.
  if (navigation.searchParams !== searchParams) {
    const tab = searchParams.get("tab") || searchParams.get("segment");
    setNavigation({
      searchParams,
      segment: tab ? resolveSettingsSegment(tab) || navigation.segment : 'general',
    });
  }
  const setActiveSegment = (segment: string) => {
    if (segment === navigation.segment) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete('segment');
    params.set('tab', segment);
    window.history.pushState(null, '', `/settings?${params.toString()}`);
    setNavigation({ searchParams, segment });
  };
  useSimpleRefreshPrevention();
  // Reset drafts and section indices on selection, not in an effect after the
  // freshly hydrated form has already mounted and started its section reads.
  return <SettingsWorkspace key={site.currentSite?.id} site={site} searchParams={searchParams}
    activeSegment={navigation.segment} setActiveSegment={setActiveSegment} />;
}

function SettingsWorkspace({ site, searchParams, activeSegment, setActiveSegment }: {
  site: ReturnType<typeof useSite>;
  searchParams: ReturnType<typeof useSearchParams>;
  activeSegment: string;
  setActiveSegment: (segment: string) => void;
}) {
  const { currentSite, updateSite, isLoading, updateSettings, refreshSites } = site;
  const { t } = useLocalization();
  const access = useOptionalScreenAccess();
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [, setIsSaving] = useState(false);
  const getCurrentSections = useSettingsQuickNav(t);

  // OAuth implicit callback finished server-side (synced Outstand accounts into settings)
  useEffect(() => {
    const oauthConnected = searchParams.get("oauth_connected");
    const oauthSite = searchParams.get("oauth_site");
    const oauthNetwork = searchParams.get("oauth_network");
    if (oauthConnected !== "1" || !oauthSite) return;
    if (!currentSite?.id) return;

    const stripOAuthParams = () => {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("oauth_connected");
      params.delete("oauth_site");
      params.delete("oauth_network");
      const qs = params.toString();
      router.replace(qs ? `/settings?${qs}` : "/settings", { scroll: false });
    };

    if (oauthSite !== currentSite.id) {
      stripOAuthParams();
      return;
    }

    const label = oauthNetwork
      ? oauthNetwork.charAt(0).toUpperCase() + oauthNetwork.slice(1)
      : "Social";
    toast.success(`${label} account connected`, {
      description: "Your social settings have been updated.",
    });
    void refreshSites().catch(() => {}).then(() => setFormKey((key) => key + 1));
    stripOAuthParams();
  }, [searchParams, currentSite?.id, router, refreshSites]);

  // Wrapper functions for save handlers
  const saveOptions = {
    currentSite: currentSite!,
    updateSite,
    updateSettings,
    refreshSites,
    setIsSaving,
    t,
  };

  const onSaveGeneral = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveGeneral(data, saveOptions);
  };

  const onSaveCompany = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveCompany(data, saveOptions);
  };

  const onSaveBranding = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveBranding(data, saveOptions);
  };

  const onSaveMarketing = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveMarketing(data, saveOptions);
  };

  const onSaveCustomerJourney = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveCustomerJourney(data, saveOptions);
  };

  const onSaveSocial = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveSocial(data, saveOptions);
  };

  const onSaveChannels = async (data: SiteFormValues) => {
    if (!currentSite) return false;
    return handleSaveChannels(data, saveOptions);
  };

  const onSaveActivities = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveActivities(data, saveOptions);
  };

  const onSaveShop = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSaveShop(data, saveOptions);
  };

  const onSavePrinters = async (data: SiteFormValues) => {
    if (!currentSite) return;
    await handleSavePrinters(data, saveOptions);
  };

  // Embedded modules manage their own forms and scope.
  const formSite = !isLoading && !['tenders', 'attendance', 'payroll', 'payroll-accounting'].includes(activeSegment) ? currentSite : null;
  const adaptedSiteData = useMemo(() => formSite ? adaptSiteToForm(formSite) : null, [formSite]);

  const activeDemo = getDemoSiteId();
  const workforceDemo = !!currentSite && activeDemo === currentSite.id && isWorkforceDemoSite(activeDemo);
  const showAttendance = !!(access?.isReady && currentSite && access.canAccessNavKey('attendance') && access.canAccessNavKey('attendanceSettings') &&
    (workforceDemo || (!activeDemo && access.isSiteAdmin && !currentSite.id.startsWith('demo-') && site.requestScope?.siteId === currentSite.id)));
  const payrollContext = getPayrollContext(access, currentSite?.id, site.requestScope);
  const showLedger = !!payrollContext && (!!payrollContext.demo || !!access?.canAccessNavKey('payrollAccountingSettings'));
  const settingsTabs = getSettingsTabs(t, showAttendance, !!payrollContext, showLedger);

  // Only show skeleton when initially loading, not when saving
  if (isLoading) {
    return (
      <div className="min-w-0 flex-1">
        {activeSegment !== "activities" && <div aria-hidden="true" className={`flex min-h-[71px] items-center px-4 md:px-16 ${stickyHeaderBorderClassName}`}>
          <Skeleton className="h-8 w-full max-w-xl rounded-full motion-reduce:animate-none" />
        </div>}
        {activeSegment.startsWith('payroll') ? <div className={reportBody}><SettingsFormSkeleton segment={activeSegment}/></div> : (
        <div className="py-8 pb-16">
          <div className="flex gap-8 justify-center max-w-[1200px] mx-auto">
            <div className="flex-1 max-w-[880px] px-4 md:px-16">
              <SettingsFormSkeleton segment={activeSegment} />
            </div>
          </div>
        </div>)}

      </div>
    );
  }

  if (!currentSite) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-gray-500">
          {t("settings.empty.noSite") || "No site selected"}
        </p>
      </div>
    );
  }

  const showSettingsTabBar = activeSegment !== "activities";

  return (
    <div className="min-w-0 flex-1">
      {showSettingsTabBar ? (
        <StickyHeader>
          <div className="flex min-w-0 items-center justify-between px-4 md:px-16 w-full">
            <Tabs
              value={activeSegment}
              onValueChange={setActiveSegment}
              className="w-auto min-w-0 flex-1 max-w-full"
            >
              <ResponsiveTabsList
                tabs={settingsTabs}
                activeTab={activeSegment}
                onTabChange={setActiveSegment}
                className="h-8 p-0.5 bg-muted/30 rounded-full"
              />
            </Tabs>
          </div>
        </StickyHeader>
      ) : null}
      {['attendance', 'payroll', 'payroll-accounting'].includes(activeSegment) && access?.screenScopeStatus === 'loading' && !workforceDemo && !currentSite.id.startsWith('demo-') ? (
        <div className={activeSegment.startsWith('payroll') ? reportBody : "mx-auto w-full max-w-4xl px-4 py-8 md:px-8"}><SettingsFormSkeleton segment={activeSegment} /></div>
      ) : activeSegment === "attendance" ? (
        showAttendance ? <AttendanceSettings embedded /> : <p role="status" className="p-4 text-sm text-muted-foreground">{t('attendance.home.access')}</p>
      ) : activeSegment === "payroll-accounting" ? (
        showLedger && payrollContext ? <section className={reportBody}>
          <h1 className="text-2xl font-semibold tracking-tight">{t('layout.sidebar.payrollAccountingSettings')}</h1>
          <LedgerSettings key={`${payrollContext.actor}:${payrollContext.site}`} context={payrollContext} />
        </section> : <p role="status" className="p-4 text-sm text-muted-foreground">{t('workforce.payroll.denied')}</p>
      ) : activeSegment === "payroll" ? (
        payrollContext ? <PayrollSettings key={`${payrollContext.actor}:${payrollContext.site}`} context={payrollContext} /> :
          <p role="status" className="p-4 text-sm text-muted-foreground">{t('workforce.payroll.denied')}</p>
      ) : activeSegment === "tenders" ? (
        <ProcurementPage screen="settings" embedded />
      ) : (
        <div className="py-8 pb-16">
          <div className="flex gap-8 justify-center max-w-[1200px] mx-auto">
            <div className="flex-1 max-w-[880px] px-4 md:px-16">
              <SiteForm
                key={formKey}
                id="settings-form"
                initialData={adaptedSiteData || undefined}
                onSaveGeneral={onSaveGeneral}
                onSaveCompany={onSaveCompany}
                onSaveBranding={onSaveBranding}
                onSaveMarketing={onSaveMarketing}
                onSaveCustomerJourney={onSaveCustomerJourney}
                onSaveSocial={onSaveSocial}
                onSaveChannels={onSaveChannels}
                onSaveActivities={onSaveActivities}
                onSaveShop={onSaveShop}
                onSavePrinters={onSavePrinters}
                activeSegment={activeSegment}
                siteId={currentSite.id}
              />
              {activeSegment === 'general' && <nav aria-label="Workforce settings" className="mt-4 flex flex-wrap gap-4 rounded-lg border p-4">
                {showAttendance &&
                  <NavigationLink className="underline" href="/settings?tab=attendance">{t('layout.sidebar.attendanceSettings')}</NavigationLink>}
                <NavigationLink className="underline" href="/hr">Human resources settings</NavigationLink>
                {payrollContext && <NavigationLink className="underline" href={payrollSettingsHref}>{t('workforce.payroll.settingsTitle')}</NavigationLink>}
                {showLedger && <NavigationLink className="underline" href={payrollAccountingSettingsHref}>{t('layout.sidebar.payrollAccountingSettings')}</NavigationLink>}
              </nav>}
            </div>
            <QuickNav sections={getCurrentSections(activeSegment)} />
          </div>
        </div>
      )}
    </div>
  );
}
