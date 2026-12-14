"use client";

import { useLayoutEffect, useState } from "react";
import type { QuickNavSection } from "@/app/components/ui/quick-nav";
import type { RoundRobinCalendar } from "@/app/context/site-types";
import {
  getActivitiesSections, getCalendarSections, getChannelsSections, getCompanySections,
  getGeneralSections, getInitialSocialSections, getInitialTeamSections, getMarketplaceSections,
  getPrintersSections, getSecretsSections, getVisitsSections,
} from "./settings-navigation";

const sectionEvents = {
  teamMembersUpdated: "team-members",
  supportChannelsUpdated: "support-channels",
  businessHoursUpdated: "business-hours",
  officeLocationsUpdated: "office-locations",
  serviceAvailableRestrictionsUpdated: "service-available-restrictions",
  serviceExclusionsAddressesUpdated: "service-exclusions-addresses",
  socialNetworksUpdated: "social-networks-section",
  printersUpdated: "printers",
};

export function useSettingsQuickNav(t: (key: string) => string, calendars?: RoundRobinCalendar[] | null) {
  const [children, setChildren] = useState<Record<string, QuickNavSection[]>>({});

  // Subscribe before the form's passive effects publish their initial lists on direct tab entry.
  useLayoutEffect(() => {
    const cleanups = Object.entries(sectionEvents).map(([event, id]) => {
      const update = (event: Event) => {
        const items = (event as CustomEvent<QuickNavSection[]>).detail;
        setChildren(previous => {
          const last = previous[id] || [];
          if (last.length === items.length && items.every((item, i) =>
            item.id === last[i].id && item.title === last[i].title && item.children === last[i].children
          )) return previous;
          return { ...previous, [id]: items };
        });
      };
      window.addEventListener(event, update);
      return () => window.removeEventListener(event, update);
    });
    return () => cleanups.forEach(cleanup => cleanup());
  }, []);

  const withChildren = (sections: QuickNavSection[]) => sections.map(section =>
    children[section.id] ? { ...section, children: children[section.id] } : section
  );

  return (activeSegment: string, showOwnership = false): QuickNavSection[] => {
    switch (activeSegment) {
      case "general": return getGeneralSections(t, showOwnership);
      case "company": return withChildren(getCompanySections(t));
      case "channels": return getChannelsSections(t, children["support-channels"]);
      case "team": return withChildren(getInitialTeamSections(t));
      case "activities": return getActivitiesSections(t);
      case "marketplace": return getMarketplaceSections(t);
      case "visits": return getVisitsSections(t);
      case "social": return withChildren(getInitialSocialSections(t));
      case "calendar": return getCalendarSections(t, calendars);
      case "secrets": return getSecretsSections(t);
      case "printers": return withChildren(getPrintersSections(t));
      default: return [];
    }
  };
}
