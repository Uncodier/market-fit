// Stored identifiers, never CSS, URLs or file paths. Keep the SQL CHECK in sync.
export const RECORD_CATEGORY_COVER_PRESETS = ["slate", "sage", "sand", "mist", "dusk", "dawn"] as const
export type RecordCategoryCoverPreset = typeof RECORD_CATEGORY_COVER_PRESETS[number]
export type CategoryAppearance = {
  icon?: string | null
  cover_preset?: RecordCategoryCoverPreset | null
  cover_asset_id?: string | null
  cover_position?: number
}

export const CATEGORY_COMMENT_LIMIT = 2000
export const CATEGORY_COMMENT_PAGE_SIZE = 50
export type RecordCategoryComment = {
  id: string
  body: string
  created_at: string
  is_mine: boolean
}