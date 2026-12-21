import { EmptyState } from "@/app/components/ui/empty-state"
import { BarChart, PieChart, Tag, User, Users } from "@/app/components/ui/icons"
import { ResponsiveTabsList } from "@/app/components/ui/responsive-tabs-list"
import { Tabs, TabsContent } from "@/app/components/ui/tabs"
import { hasPropertyValue } from "@/app/leads/components/PropertyRow"
import type { Segment } from "../types"
import { AudienceWidget, entries, fields, labelFor, widgetGrid } from "./AudienceWidget"

const sections = [
  { value: "demographics", label: "Demographics", Icon: Users },
  { value: "psychographics", label: "Psychographics", Icon: PieChart },
  { value: "behavioralTraits", label: "Behavioral", Icon: BarChart },
  { value: "professionalContext", label: "Professional", Icon: User },
  { value: "customAttributes", label: "Custom", Icon: Tag },
]

interface Props {
  segment: Segment
  activeSection: string
  onSectionChange: (section: string) => void
}

export default function SegmentICPTab({ segment, activeSection, onSectionChange }: Props) {
  const profile = fields(segment.icp?.profile)
  if (!hasPropertyValue(profile)) {
    return <EmptyState variant="simple" icon={<Users />} title="No ICP profile available"
      description="This segment does not have an ideal customer profile yet." />
  }
  const first = sections.find(({ value }) => hasPropertyValue(profile[value]))
  const selected = activeSection || first?.value || "demographics"

  return (
    <section className="min-w-0 space-y-4">
      <div className="space-y-1 break-words">
        <h2 className="text-base font-semibold">{typeof profile.name === "string" && profile.name || "Ideal customer profile"}</h2>
        {typeof profile.description === "string" && <p className="text-sm text-muted-foreground">{profile.description}</p>}
      </div>
      <Tabs value={selected} onValueChange={onSectionChange}>
        <ResponsiveTabsList tabs={sections} activeTab={selected} onTabChange={onSectionChange}
          aria-label="Ideal Customer Profile" className="h-8 rounded-full bg-muted/30 p-0.5"
          triggerClassName="h-7 rounded-full px-3 text-xs font-medium" />
        {sections.map(({ value, label, Icon }) => {
          const group = profile[value]
          return (
            <TabsContent key={value} value={value} className="mt-4">
              {!hasPropertyValue(group) ? (
                <EmptyState variant="simple" icon={<Icon />} title={`No ${label.toLowerCase()} data`}
                  description="This section is not included in the saved profile." />
              ) : (
                <div className={widgetGrid}>
                  {entries(group).length ? entries(group).map(([key, data]) => (
                    <AudienceWidget key={key} title={labelFor(key)} icon={<Icon />} data={data}
                      locations={key === "locations" ? data : undefined} />
                  )) : <AudienceWidget title={labelFor(value)} icon={<Icon />} data={group} />}
                </div>
              )}
            </TabsContent>
          )
        })}
      </Tabs>
    </section>
  )
}