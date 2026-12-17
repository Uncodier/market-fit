import type { RelationCardinality } from "../../lib/relation-values"
import type { RecordCategory, RecordItem } from "../../actions"
import type { SelectColorSettings } from "../../lib/select-option-colors"

export interface InsightField extends SelectColorSettings {
  id: string
  name: string
  label?: string
  type: string
  relationCardinality?: RelationCardinality
  relationTarget?: string
  targetCategoryId?: string
  aiPreview?: {
    enabled?: boolean
    promptTemplate?: string
  }
}

export interface InsightsTabProps {
  fields: InsightField[]
  formData: RecordItem["data"]
  description?: string
  record?: Partial<Omit<RecordItem, "category">> & {
    category?: Pick<RecordCategory, "name" | "primary_date_field_id">
  }
  relationsData?: RecordItem["relations"]
}

export type InsightChartPoint = {
  date: string
  rawDate: Date
  id?: string
  values: Record<string, number | null>
}

interface CrossContext {
  catName: string
  catVal: string
  isRelation: boolean
  count: number
}

export type InsightCross = CrossContext & (
  | {
      type: "cat_vs_num"
      numName: string
      subsetAvg: number
      overallAvg: number
      diff: number
    }
  | {
      type: "cat_vs_cat"
      otherCatName: string
      otherCatVal: string
      isOtherRelation: boolean
      totalSubset: number
      percentage: number
    }
)