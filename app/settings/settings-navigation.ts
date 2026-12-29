import type { QuickNavSection } from "@/app/components/ui/quick-nav";
import { ADS_SETTINGS_NAV_KEY, ADS_SETTINGS_TAB, getAdsSettingsTitle } from "./ads-settings-config";

// Section configurations for quick navigation
export const getGeneralSections = (t: (key: string) => string, showOwnership = false): QuickNavSection[] => [
  {
    id: "site-information",
    title: t("settings.nav.siteInfo") || "Site Information",
  },
  {
    id: "web-resources",
    title: t("settings.nav.webResources") || "Web Resources",
  },
  ...(showOwnership ? [
    { id: "site-ownership", title: t("settings.nav.siteOwnership") },
    { id: "site-danger-zone", title: t("dangerZone") },
  ] : []),
];

export const getCompanySections = (t: (key: string) => string): QuickNavSection[] => [
  {
    id: "company-profile",
    title: t("settings.nav.companyProfile") || "Company Profile",
  },
  {
    id: "office-locations",
    title: t("settings.nav.officeLocations") || "Office Locations",
    children: [],
  },
  {
    id: "service-available-restrictions",
    title:
      t("settings.nav.serviceRestrictions") || "Service Available Restrictions",
    children: [],
  },
  {
    id: "service-exclusions-addresses",
    title:
      t("settings.nav.serviceExclusions") || "Service Exclusions Addresses",
    children: [],
  },
  {
    id: "business-hours",
    title: t("settings.nav.businessHours") || "Business Hours",
    children: [],
  },
];

export const getMarketplaceSections = (
  t: (key: string) => string,
): QuickNavSection[] => [
  { id: "shop-share", title: t("settings.nav.shopShare") },
  { id: "shop-kiosk-share", title: t("settings.nav.shopKiosks") },
  { id: "shop-hero", title: t("settings.nav.shopHero") || "Storefront Hero" },
  {
    id: "shop-trust",
    title: t("settings.nav.shopTrust") || "Trust & Policies",
  },
  { id: "shop-payouts", title: t("settings.nav.shopPayouts") },
  { id: "shop-payments", title: t("paymentDeliveryPolicy") },
  { id: "shop-self-service", title: t("settings.nav.shopSelfService") },
];

export const getVisitsSections = (t: (key: string) => string): QuickNavSection[] => [
  {
    id: "visits-channels",
    title: t("settings.nav.visitsChannels") || "Visit channels",
  },
  { id: "visits-terms", title: t("settings.nav.visitsTerms") || "Visit Terms" },
];

export const getChannelsSections = (
  t: (key: string) => string,
  channels: QuickNavSection[] = [],
): QuickNavSection[] => [
  { id: "support-channels", title: t("settings.nav.supportChannels"), children: channels },
  {
    id: "website-channel",
    title: t("settings.nav.websiteChannel") || "Website Channel",
  },
];

export const getInitialSocialSections = (
  t: (key: string) => string,
): QuickNavSection[] => [
  {
    id: "social-networks-section",
    title: t("settings.nav.socialNetworks") || "Social Networks",
    children: [],
  },
];

export const getInitialTeamSections = (
  t: (key: string) => string,
): QuickNavSection[] => [
  {
    id: "team-members",
    title: t("settings.nav.teamMembers") || "Team Members",
    children: [],
  },
];

export const getInitialCopywritingSections = (
  t: (key: string) => string,
): QuickNavSection[] => [
  {
    id: "copywriting-collection",
    title: t("settings.nav.copySequences") || "Copy Sequences",
    children: [],
  },
];

export const getActivitiesSections = (
  t: (key: string) => string,
): QuickNavSection[] => [
  {
    id: "activities",
    title: t("settings.nav.activities") || "AI Activities",
    children: [
      { id: "activity-conversation_automation_snooze", title: t("settings.nav.activity.automationSnooze") },
      {
        id: "activity-daily_resume_and_stand_up",
        title:
          t("settings.nav.activity.dailyResume") || "Daily Resume and Stand Up",
      },
      {
        id: "activity-local_lead_generation",
        title: t("settings.nav.activity.localLead") || "Local Lead Generation",
      },
      {
        id: "activity-icp_lead_generation",
        title: t("settings.nav.activity.icpLead") || "ICP Lead Generation",
      },
      {
        id: "activity-leads_initial_cold_outreach",
        title:
          t("settings.nav.activity.leadsCold") || "Leads Initial Cold Outreach",
      },
      {
        id: "activity-leads_follow_up",
        title: t("settings.nav.activity.leadsFollowUp") || "Leads Follow Up",
      },
      { id: "activity-invoices_due", title: t("settings.nav.activity.invoicesDue") },
      {
        id: "activity-email_sync",
        title: t("settings.nav.activity.emailSync") || "Email Sync",
      },
      {
        id: "activity-assign_leads_to_team",
        title: t("settings.nav.activity.assignLeads") || "Assign Leads to Team",
      },
      {
        id: "activity-notify_team_on_inbound_conversations",
        title:
          t("settings.nav.activity.notifyTeam") ||
          "Notify Team on Inbound Conversations",
      },
      {
        id: "activity-supervise_conversations",
        title:
          t("settings.nav.activity.superviseConversations") ||
          "Supervise Conversations",
      },
    ],
  },
];

export const getCalendarSections = (
  t: (key: string) => string, calendars?: readonly { id: string; name: string }[] | null,
): QuickNavSection[] => [
  {
    id: "calendars", title: t("settings.calendars.title"),
    children: calendars?.map(calendar => ({ id: `calendar-${calendar.id}`, title: calendar.name })) ?? [],
  },
];

export const getSecretsSections = (t: (key: string) => string): QuickNavSection[] => [
  { id: "secrets", title: t("settings.nav.secrets") || "Secrets & Envs" },
];

export const getPrintersSections = (t: (key: string) => string): QuickNavSection[] => [
  {
    id: "printers",
    title: t("settings.nav.printers") || "Printers",
    children: [],
  },
];

export type SettingsNavigationItem = { value: string; label: string; navKey: string };

export const getSettingsNavigationItems = (t: (key: string) => string, showAttendance = false, showPayroll = false, showAds = true, showHr = false): SettingsNavigationItem[] => [
    {
      value: "general",
      label: t("settings.tabs.general") || "General Settings",
      navKey: "settingsGeneral",
    },
    ...(showHr ? [{ value: "hr", label: t("workforce.people.hr"), navKey: "humanResources" }] : []),
    ...(showAttendance ? [{ value: "attendance", label: t("layout.sidebar.attendance"), navKey: "attendanceSettings" }] : []),
    ...(showPayroll ? [{ value: "payroll", label: t("layout.sidebar.payroll"), navKey: "payroll" }] : []),
    { value: "company", label: t("settings.tabs.company") || "Company", navKey: "company" },
    { value: "commerce", label: t("settings.tabs.commerce") || "Commerce Settings", navKey: "commerceSettings" },
    {
      value: "marketplace",
      label: t("settings.tabs.marketplace") || "Marketplace",
      navKey: "marketplace",
    },
    { value: "tenders", label: t("procurement.workflow.tender.tenders") || "Tenders", navKey: "procurementTenders" },
    { value: "visits", label: t("settings.tabs.visits") || "Visits", navKey: "settingsVisits" },
    {
      value: "channels",
      label: t("settings.tabs.channels") || "Agent Channels",
      navKey: "channels",
    },
    ...(showAds ? [{ value: ADS_SETTINGS_TAB, label: getAdsSettingsTitle(t), navKey: ADS_SETTINGS_NAV_KEY }] : []),
    { value: "team", label: t("settings.tabs.team") || "Team", navKey: "team" },
    { value: "activities", label: t("settings.nav.activities") || "AI Activities", navKey: "activities" },
    { value: "calendar", label: t("settings.tabs.calendar") || "Calendar", navKey: "calendar" },
    { value: "secrets", label: t("settings.tabs.secrets") || "Secrets", navKey: "applicationsSecrets" },
    { value: "printers", label: t("settings.tabs.printers") || "Printers", navKey: "printers" },
    {
      value: "social",
      label: t("settings.nav.socialNetworks") || "Social Networks",
      navKey: "social",
    },
];

export function resolveSettingsSegment(tab: string | null): string | null {
  if (tab === "procurement") return "tenders";
  return tab && ["general", "hr", "attendance", "payroll", "payroll-accounting", "company", "commerce", "channels", ADS_SETTINGS_TAB, "team", "activities", "social", "calendar", "secrets", "marketplace", "visits", "printers", "tenders"].includes(tab) ? tab : null;
}
