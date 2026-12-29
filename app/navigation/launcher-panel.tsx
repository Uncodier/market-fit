import { ModuleTile } from "@/app/components/navigation/ModuleTile"
import { useSidebarNavKeys } from "@/app/components/navigation/use-sidebar-nav-keys"
import { LAUNCHER_APPS, LAUNCHER_GROUPS, type LauncherView } from "@/app/config/launcher-groups"
import { AREA_ICON, getAreaFamilyAccent } from "@/app/config/module-visuals"
import { getNavItemTitle, type AreaNavItem, type WorkspaceArea } from "@/app/config/navigation-areas"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"
import { cn } from "@/lib/utils"

type LauncherApp = { area: WorkspaceArea; item: AreaNavItem; title: string }

interface LauncherPanelProps {
  view: LauncherView
  searchQuery: string
  onOpen: (item: AreaNavItem) => void
}

export function LauncherPanel({ view, searchQuery, onOpen }: LauncherPanelProps) {
  const { t, locale } = useLocalization()
  const screenAccess = useOptionalScreenAccess()
  const sidebarNavKeys = useSidebarNavKeys()
  const query = searchQuery.trim().toLowerCase()
  const searchHR = ["hr", "rrhh"].includes(query.replace(/[.\s]/g, ""))
  const matchesApp = (app: LauncherApp) => app.title.toLowerCase().includes(query) ||
    (app.item.key === "humanResources" && searchHR)
  const allowedApps = new Map<string, LauncherApp>()

  for (const { area, item } of LAUNCHER_APPS) {
    if (item.key === "canvases") {
      // Discovery is separate from editor rollout. The destination still gates all data and actions.
      if (!(screenAccess?.canDiscoverCanvas ?? screenAccess?.canAccessNavKey(item.key))) continue
    } else
    // Profile is account-level and remains available regardless of site permissions.
    if (item.key !== "profile" && screenAccess && !screenAccess.canAccessNavKey(item.key)) continue
    allowedApps.set(item.key, { area, item, title: getNavItemTitle(item, t) })
  }

  // A guided-tour anchor belongs to the first visible copy of an app in this panel.
  const anchored = new Set<string>()
  const renderGrid = (apps: LauncherApp[]) => (
    <div className="grid grid-cols-3 gap-x-2 gap-y-6 md:flex md:flex-wrap md:gap-8">
      {apps.map(({ area, item, title }) => {
        const id = anchored.has(item.key) ? undefined : `tour-app-${item.key}`
        anchored.add(item.key)
        return (
          <ModuleTile
            key={item.key}
            id={id}
            area={area}
            itemKey={item.key}
            title={title}
            inMenu={sidebarNavKeys.has(item.key)}
            onClick={() => onOpen(item)}
          />
        )
      })}
    </div>
  )
  const noMatches = <p role="status" className="text-center text-sm text-muted-foreground">{t("appsLauncher.noMatches")}</p>

  if (view === "az") {
    const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true })
    const apps = [...allowedApps.values()].filter(matchesApp)
    apps.sort((a, b) => collator.compare(a.title, b.title))
    return apps.length ? renderGrid(apps) : noMatches
  }

  const groups = LAUNCHER_GROUPS[view].flatMap(({ titleKey, accentArea, appKeys }) => {
    const label = t(titleKey)
    const title = view === "role" && label === titleKey ? accentArea : label
    const matchGroup = view !== "role" && title.toLowerCase().includes(query)
    const apps = appKeys.flatMap(key => {
      const app = allowedApps.get(key)
      return app && (matchGroup || matchesApp(app)) ? [app] : []
    })
    return apps.length ? [{ titleKey, title, accentArea, apps }] : []
  })

  if (!groups.length) {
    return noMatches
  }

  return (
    <div className="flex flex-col gap-12 w-full pb-12">
      {groups.map(({ titleKey, title, accentArea, apps }) => {
        const accent = getAreaFamilyAccent(accentArea)
        const Icon = AREA_ICON[accentArea]
        return (
          <section key={titleKey} aria-label={title} className="flex flex-col gap-6">
            <div className="flex items-center gap-2.5 px-1">
              <div
                className="flex items-center justify-center w-8 h-8 shrink-0 rounded-lg [corner-shape:squircle]"
                style={{
                  background: `linear-gradient(135deg, ${accent}33 0%, ${accent}14 100%)`,
                  boxShadow: `0 2px 8px -2px ${accent}40`,
                }}
              >
                <Icon style={{ color: accent }} size={18} />
              </div>
              <h2 className={cn("text-lg font-semibold text-foreground tracking-tight", view === "role" && "capitalize")}>{title}</h2>
            </div>
            {renderGrid(apps)}
          </section>
        )
      })}
    </div>
  )
}