import { EmptyState } from "@/app/components/ui/empty-state"
import { BarChart, Globe, Tag, Users } from "@/app/components/ui/icons"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { hasPropertyValue } from "@/app/leads/components/PropertyRow"
import type { Segment } from "../types"
import type { NewAdPlatformType } from "./analysisComponents/types"
import { AudienceWidget, fields, widgetGrid } from "./AudienceWidget"
import { SegmentMetricsWidget } from "./SegmentMetricsWidget"

const platforms: Record<NewAdPlatformType, string> = {
  googleAds: "Google Ads", facebookAds: "Facebook Ads", linkedInAds: "LinkedIn Ads", tiktokAds: "TikTok Ads",
}

function targeting(segment: Segment, key: NewAdPlatformType) {
  for (const source of [segment.analysis, segment.audience]) {
    let parsed: unknown = source
    if (typeof source === "string") {
      try { parsed = JSON.parse(source) } catch { continue }
    }
    for (const record of Array.isArray(parsed) ? parsed : [parsed]) {
      const item = fields(record)
      const data = fields(item.data)
      const platform = fields(data.adPlatforms)[key] ?? fields(item.adPlatforms)[key] ?? item[key]
      if (hasPropertyValue(platform)) return fields(platform)
    }
  }
  return {}
}

interface Props {
  segment: Segment
  selectedAdPlatform: NewAdPlatformType
  onPlatformChange: (key: NewAdPlatformType) => void
}

export default function SegmentAnalysisTab({ segment, selectedAdPlatform, onPlatformChange }: Props) {
  const data = targeting(segment, selectedAdPlatform)
  const { demographics, locations, geoTargeting, keywords, ...behavior } = data
  const geography = hasPropertyValue(geoTargeting) && hasPropertyValue(locations)
    ? { locations, geoTargeting } : hasPropertyValue(geoTargeting) ? geoTargeting : locations
  const countries = fields(geoTargeting).countries ?? fields(locations).countries ?? locations

  return (
    <div className="space-y-6">
      <SegmentMetricsWidget segmentId={segment.id} />
      <section className="space-y-4 border-t border-border/50 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Audience targeting</h2>
          <Select value={selectedAdPlatform} onValueChange={value => onPlatformChange(value as NewAdPlatformType)}>
            <SelectTrigger aria-label="Ad Platform" className="h-8 w-40 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(platforms).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {hasPropertyValue(data) ? (
          <div className={widgetGrid}>
            <AudienceWidget title="Demographics" icon={<Users />} data={demographics} />
            <AudienceWidget title="Interests and behavior" icon={<BarChart />} data={behavior} />
            <AudienceWidget title="Locations" icon={<Globe />} data={geography} locations={countries} />
            <AudienceWidget title="Keywords" icon={<Tag />} data={keywords} />
          </div>
        ) : (
          <EmptyState variant="simple" icon={<BarChart />} title="No targeting data"
            description={`No audience analysis is available for ${platforms[selectedAdPlatform]}. Try another ad platform.`} />
        )}
      </section>
    </div>
  )
}