"use client";

import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext";
import { useContext, useState, useEffect, useMemo } from "react";
import { AuthContext } from "@/app/components/auth/auth-context";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSimpleRefreshPrevention } from "@/app/hooks/use-prevent-refresh";
import { useSite } from "@/app/context/SiteContext";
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
import { useLocalization } from "@/app/context/LocalizationContext";
import dynamic from "next/dynamic";
import { ProcurementPage } from "@/app/purchases/procurement/components/procurement-page";
import { SettingsFormSkeleton } from "./settings-form-skeleton";
import { getSettingsNavigationItems, resolveSettingsSegment } from "./settings-navigation";
import { useSettingsQuickNav } from "./use-settings-quick-nav";
import { getPayrollContext } from "@/app/payroll/access";
import { getDemoSiteId } from '@/lib/demo-utils';
import { isKnownDemoSite } from '@/lib/demo-data/registry';
import { isWorkforceDemoSite } from '@/lib/demo-data/workforce';
import { ADS_SETTINGS_NAV_KEY, ADS_SETTINGS_TAB } from "./ads-settings-config";
import { SettingsContentLayout } from "./settings-content-layout";
import { SettingsWorkspaceLayout } from "./settings-workspace-layout";

const CommerceSettings = dynamic(() => import("./commerce-settings").then(module => module.CommerceSettings), {
  loading: () => <SettingsFormSkeleton segment="commerce" />,
});

const HrSettings = dynamic(() => import("./hr-settings").then(module => module.HrSettings), {
  loading: () => <SettingsFormSkeleton segment="hr" />,
});

const PayrollSettings = dynamic(() => import("@/app/payroll/settings/payroll-settings").then(module => module.PayrollSettings), {
  loading: () => <SettingsContentLayout wide><SettingsFormSkeleton segment="payroll" /></SettingsContentLayout>,
});

const AttendanceSettings = dynamic(() => import("@/app/attendance/settings/attendance-settings").then(module => module.AttendanceSettings), {
  loading: () => <SettingsContentLayout><SettingsFormSkeleton segment="attendance" /></SettingsContentLayout>,
});

const AdsConnectorsSettings = dynamic(() => import("./ads-connectors-settings").then(module => module.AdsConnectorsSettings), {
  loading: () => <SettingsContentLayout><SettingsFormSkeleton segment={ADS_SETTINGS_TAB} /></SettingsContentLayout>,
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
  const auth = useContext(AuthContext);
  const { t } = useLocalization();
  const access = useOptionalScreenAccess();
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [, setIsSaving] = useState(false);
  const getCurrentSections = useSettingsQuickNav(t, currentSite?.settings?.calendars);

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

  const onSaveGeneral = (data: SiteFormValues, fields?: readonly (keyof SiteFormValues)[]) =>
    currentSite ? handleSaveGeneral(data, saveOptions, fields) : false;

  const onSaveCompany = (data: SiteFormValues, fields?: readonly (keyof SiteFormValues)[]) =>
    currentSite ? handleSaveCompany(data, saveOptions, fields) : false;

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

  // Standalone deep links do not initialize the site form. Once visited, keep its
  // draft for this workspace, including Company editors with component-local state.
  const standalone = ['commerce', 'tenders', 'hr', 'attendance', 'payroll', 'payroll-accounting', ADS_SETTINGS_TAB].includes(activeSegment);
  const [lastFormSegment, setLastFormSegment] = useState<string | null>(null);
  if (currentSite && !isLoading && !standalone && activeSegment !== lastFormSegment) {
    setLastFormSegment(activeSegment);
  }
  // Other tabs can release their panels (and subscriptions); their form values live in SiteForm.
  const formSegment = standalone && lastFormSegment === 'company' ? 'company' : activeSegment;
  const formSite = !isLoading && lastFormSegment ? currentSite : null;
  const adaptedSiteData = useMemo(() => formSite ? adaptSiteToForm(formSite) : null, [formSite]);

  const activeDemo = getDemoSiteId();
  const workforceDemo = !!currentSite && activeDemo === currentSite.id && isWorkforceDemoSite(activeDemo);
  const workforceAdmin = access?.isReady && currentSite && (workforceDemo || (!activeDemo && access.isSiteAdmin &&
    !currentSite.id.startsWith('demo-') && site.requestScope?.siteId === currentSite.id));
  const showAttendance = !!(workforceAdmin && access?.canAccessNavKey('attendance') && access.canAccessNavKey('attendanceSettings'));
  const showHr = !!(workforceAdmin && (workforceDemo || site.requestScope?.actorId) && access?.canAccessNavKey('humanResources'));
  const payrollContext = getPayrollContext(access, currentSite?.id, site.requestScope);
  const showLedger = !!payrollContext && (!!payrollContext.demo || !!access?.canAccessNavKey('payrollAccountingSettings'));
  const showAds = access?.canAccessNavKey(ADS_SETTINGS_NAV_KEY) !== false && access?.screenScopeStatus !== 'denied';
  const commerceDemo = isKnownDemoSite(currentSite?.id);
  const showCommerce = access?.canAccessNavKey('commerceSettings') && (commerceDemo || access.screenScopeStatus !== 'denied');
  const showOwnership = !!(auth?.user && !auth.isLoading && auth.user.id === currentSite?.user_id);
  const hideSectionNavigation = searchParams.get('settingsNav') === 'hidden';
  const sidebar = hideSectionNavigation ? undefined : {
    items: getSettingsNavigationItems(t, showAttendance, !!payrollContext, showAds, showHr)
      .filter(item => item.navKey !== 'commerceSettings' || showCommerce)
      .filter(item => item.navKey !== 'activities' || access?.canAccessNavKey('activities') !== false),
    activeSegment: activeSegment === 'payroll-accounting' && showLedger ? 'payroll' : activeSegment,
    loading: isLoading,
    onSelect: setActiveSegment,
  };

  // Only show skeleton when initially loading, not when saving
  if (isLoading) {
    return (
      <SettingsWorkspaceLayout sidebar={sidebar}>
        <SettingsContentLayout wide={activeSegment.startsWith('payroll')}><SettingsFormSkeleton segment={activeSegment} /></SettingsContentLayout>
      </SettingsWorkspaceLayout>
    );
  }

  if (!currentSite) {
    return (
      <div className="flex flex-1 items-center justify-center bg-background">
        <p className="text-muted-foreground">
          {t("settings.empty.noSite") || "No site selected"}
        </p>
      </div>
    );
  }

  return (
    <SettingsWorkspaceLayout sidebar={sidebar}>
      {['hr', 'attendance', 'payroll', 'payroll-accounting'].includes(activeSegment) && access?.screenScopeStatus === 'loading' && !workforceDemo && !currentSite.id.startsWith('demo-') ? (
        <SettingsContentLayout wide={activeSegment.startsWith('payroll')}><SettingsFormSkeleton segment={activeSegment} /></SettingsContentLayout>
      ) : activeSegment === "hr" ? (
        <SettingsContentLayout>
          {showHr ? <HrSettings key={site.requestScope?.actorId} siteId={currentSite.id} actorId={site.requestScope?.actorId} demo={workforceDemo} /> :
            <p role="status">{t('workforce.people.denied')}</p>}
        </SettingsContentLayout>
      ) : activeSegment === "attendance" ? (
        showAttendance ? <AttendanceSettings embedded /> : <p role="status" className="p-4 text-sm text-muted-foreground">{t('attendance.home.access')}</p>
      ) : activeSegment === "payroll" || activeSegment === "payroll-accounting" ? (
        payrollContext && (activeSegment === 'payroll' || showLedger) ? <PayrollSettings key={`${payrollContext.actor}:${payrollContext.site}`} context={payrollContext} showLedger={showLedger} ledgerFirst={activeSegment === 'payroll-accounting'} /> :
          <p role="status" className="p-4 text-sm text-muted-foreground">{t('workforce.payroll.denied')}</p>
      ) : activeSegment === "commerce" ? (
        <SettingsContentLayout>
          {!commerceDemo && access?.screenScopeStatus === 'loading' ? <SettingsFormSkeleton segment="commerce" /> :
            showCommerce ? <CommerceSettings key={site.requestScope?.actorId} siteId={currentSite.id} actorId={site.requestScope?.actorId} /> :
              <p role="status">{t('settings.commerce.denied')}</p>}
        </SettingsContentLayout>
      ) : activeSegment === "tenders" ? (
        <ProcurementPage screen="settings" embedded />
      ) : activeSegment === ADS_SETTINGS_TAB ? (
        <AdsConnectorsSettings />
      ) : null}
      {lastFormSegment && (
        <SettingsContentLayout hidden={standalone} sections={standalone ? [] : getCurrentSections(activeSegment, showOwnership)}>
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
            activeSegment={formSegment}
            siteId={currentSite.id}
          />
        </SettingsContentLayout>
      )}
    </SettingsWorkspaceLayout>
  );
}
