import React from "react"
import { CrmDetailBody } from "@/app/components/skeletons/crm-detail-body"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { StickyHeader } from "@/app/components/ui/sticky-header"

export function LeadDetailSkeleton() {
  return (
    <div className="flex-1 p-0">
      <Tabs defaultValue="journey">
        <StickyHeader>
          <div className="pt-0 flex-1">
            <div className="flex items-center justify-between w-full gap-4">
              <TabsList>
                <TabsTrigger value="journey">Customer Journey</TabsTrigger>
                <TabsTrigger value="conversations">Conversations</TabsTrigger>
                <TabsTrigger value="deals">Deals</TabsTrigger>
                <TabsTrigger value="sales">Sales</TabsTrigger>
                <TabsTrigger value="digital-behavior">Digital Behavior</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2 shrink-0">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-6 w-16 rounded-full" />
                ))}
              </div>
            </div>
          </div>
        </StickyHeader>

        <CrmDetailBody />
      </Tabs>
    </div>
  )
}
