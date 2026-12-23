import React from "react"
import { CrmDetailBody } from "@/app/components/skeletons/crm-detail-body"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { StickyHeader } from "@/app/components/ui/sticky-header"

export function TaskDetailSkeleton() {
  return (
    <div className="flex-1 p-0">
      <Tabs defaultValue="overview">
        <StickyHeader>
          <div className="pt-0 flex-1">
            <div className="flex items-center justify-between w-full gap-4">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="financials">Finances</TabsTrigger>
                <TabsTrigger value="promotions">Promotions</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2 shrink-0">
                {Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} className="h-6 w-16 rounded-full" />
                ))}
              </div>
            </div>
          </div>
        </StickyHeader>

        <CrmDetailBody campaign />
      </Tabs>
    </div>
  )
}
