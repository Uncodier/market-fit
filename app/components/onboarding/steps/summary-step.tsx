"use client"

import { CheckCircle2, Edit } from "../../ui/icons"
import { ONBOARDING_STEP } from "../constants/onboarding-constants"
import type { SiteOnboardingValues } from "../schemas/onboarding-schema"

interface SummaryStepProps {
  values: SiteOnboardingValues
  onEditStep: (stepId: number) => void
}

export function SummaryStep({ values, onEditStep }: SummaryStepProps) {
  const hasBasicInfo = values.name && values.url
  const hasBusinessHours = values.business_hours?.some((hours) => hours.name)
  const hasLocations = values.locations?.some((location) => location.name)
  const hasCompanyInfo = values.about || values.company_size || values.industry
  const hasProductsServices = (values.products && values.products.length > 0) || (values.services && values.services.length > 0)

  const summaryItems = [
    { id: ONBOARDING_STEP.BASIC_INFO, title: "Basic Information", filled: hasBasicInfo, value: values.name },
    { id: ONBOARDING_STEP.BUSINESS_HOURS, title: "Business Hours", filled: !!hasBusinessHours, value: hasBusinessHours ? `${values.business_hours?.length} schedules` : "Not provided" },
    { id: ONBOARDING_STEP.LOCATIONS, title: "Locations", filled: !!hasLocations, value: hasLocations ? `${values.locations?.length} locations` : "Not provided" },
    { id: ONBOARDING_STEP.COMPANY_INFO, title: "Company Information", filled: !!hasCompanyInfo, value: hasCompanyInfo ? "Provided" : "Not provided" },
    { id: ONBOARDING_STEP.PRODUCTS_SERVICES, title: "Products & Services", filled: !!hasProductsServices, value: hasProductsServices ? "Provided" : "Not provided" },
  ]

  return (
    <div className="space-y-6">
      <div className="grid gap-4">
        {summaryItems.map((item) => (
          <div key={item.id} className="flex items-center justify-between p-4 rounded-lg border bg-card">
            <div className="flex items-center gap-4">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${item.filled ? 'bg-green-600 text-white' : 'bg-muted text-muted-foreground'}`}>
                {item.filled ? <CheckCircle2 className="h-4 w-4" /> : <span className="text-xs">{item.id}</span>}
              </div>
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-sm text-muted-foreground">{item.value}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label={`Edit ${item.title}`}
              onClick={() => onEditStep(item.id)}
              className="p-2 hover:bg-muted rounded-md text-muted-foreground transition-colors flex items-center gap-2 text-sm"
            >
              <Edit className="h-4 w-4" />
              <span className="hidden sm:inline">Edit</span>
            </button>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-muted/50 p-4 mt-6">
        <p className="text-sm text-muted-foreground text-center">
          Review your information. You can skip any optional steps or go back to edit them. Once you&apos;re ready, click &quot;Create Project&quot; to set up your new site.
        </p>
      </div>
    </div>
  )
}
