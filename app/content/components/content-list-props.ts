import type { ContentAssetWithDetails } from "@/app/assets/actions"
import type { ContentPerformanceRow } from "@/app/components/dashboard/social-metrics-types"
import type { ContentItem } from "../actions"

export interface ContentPostPreview {
  id: string
  containers?: { content?: string }[]
  text?: string
  socialAccounts?: (string | { network?: string })[]
  social_account?: { network?: string }
}

export interface ContentListProps {
  contentItems: ContentItem[]
  segments: { id: string; name: string }[]
  campaigns: { id: string; title: string }[]
  onContentClick: (content: ContentItem, order?: ContentItem[]) => void
  onRatingChange?: (contentId: string, rating: number) => void
  assetsByContentId?: Record<string, ContentAssetWithDetails[]>
  outstandPosts?: ContentPostPreview[]
  performanceData?: { byContentId: Record<string, ContentPerformanceRow>; byPostId: Record<string, ContentPerformanceRow> }
}