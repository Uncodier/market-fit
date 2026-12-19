import { createElement, useEffect, useRef, useState } from "react"
import { loadCoverImages, type CoverImage } from "../lib/cover-assets"
import type { CategoryAppearance as Updates } from "../lib/category-presentation"
import { Button } from "@/app/components/ui/button"
import { EmojiPicker } from "@/app/components/ui/emoji-picker"
import { FileText, Palette } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { isDemoSiteId } from "@/lib/demo-utils"
import type { RecordCategory } from "../actions"
import { CategoryHeaderComments } from "./CategoryHeaderComments"
import { CategoryMemberAccess } from "./CategoryMemberAccess"
import { CategoryCoverBanner, CategoryCoverPicker } from "./CategoryHeaderCover"
import { getCategoryIconComponent, isEmojiIcon } from "./category-icon"

type Props = { category: RecordCategory; canEdit: boolean; grantsDisabled?: boolean; onSave: (category: RecordCategory, updates: Updates) => Promise<{ error?: string }> }

const actionClass = "h-8 gap-1.5 rounded-md px-2 py-1 text-xs font-normal text-muted-foreground"

export function CategoryHeaderChrome(props: Props) {
  const { category, canEdit } = props
  // Remount dialogs, drafts and pending writes together. A late result can only
  // update its original component, not another category (or a new access scope).
  return <CategoryChrome key={`${category.site_id}:${category.id}:${canEdit}:${category.cover_preset !== undefined}`} {...props} />
}

function CategoryChrome({ category, canEdit, grantsDisabled, onSave }: Props) {
  const { t } = useLocalization()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ field: "icon" | "cover_preset"; message: string } | null>(null)
  const saving = useRef(false)
  const liveSite = !isDemoSiteId(category.site_id)
  const editable = canEdit && liveSite
  const hasPresentation = category.cover_preset !== undefined && liveSite
  const assetId = liveSite ? category.cover_asset_id : null
  const [image, setImage] = useState<CoverImage>()
  const current = image?.id === assetId ? image : undefined
  useEffect(() => {
    if (!assetId) return
    let active = true
    loadCoverImages(category.site_id, assetId).then(([row]) => {
      if (active) setImage(row)
    }).catch(() => { if (active) setImage(undefined) })
    return () => { active = false }
  }, [assetId, category.site_id])

  async function save(updates: Updates) {
    if (!editable || saving.current || ("cover_preset" in updates && !hasPresentation)) return false
    const field = "icon" in updates ? "icon" : "cover_preset"
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await onSave(category, updates)
      if (result.error) {
        setError({ field, message: result.error })
        return false
      }
      return true
    } catch {
      setError({ field, message: t("records.header.saveFailed") })
      return false
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const icon = category.icon && <span aria-hidden="true" className="inline-flex size-14 items-center justify-center text-[2.75rem] leading-none">
    {isEmojiIcon(category.icon) ? category.icon : createElement(getCategoryIconComponent(category.icon) ?? FileText, { className: "!size-10" })}
  </span>
  return <>
    {(category.cover_preset || assetId) && <CategoryCoverBanner preset={category.cover_preset} image={current} position={category.cover_position} />}
    {icon && <div className={`relative mb-2 w-fit ${category.cover_preset || assetId ? "-mt-8" : ""}`}>{editable ? <EmojiPicker value={category.icon ?? undefined} disabled={busy}
      onChange={value => void save({ icon: value })} trigger={<Button type="button" variant="ghost"
        aria-label={t("records.header.changeIcon")} title={t("records.header.changeIcon")} className="size-14 rounded-md p-0">{icon}</Button>} /> : icon}</div>}
    {(editable || hasPresentation) && <div className="-ml-2 mb-2 flex flex-wrap items-center gap-x-1">
      {editable && !category.icon && <EmojiPicker disabled={busy} onChange={value => void save({ icon: value })}
        trigger={<Button type="button" size="sm" variant="ghost" className={actionClass}>
          <Palette size={15} />{t("records.header.addIcon")}
        </Button>} />}
      {editable && category.cover_preset !== undefined && <CategoryCoverPicker preset={category.cover_preset} busy={busy}
        site={category.site_id} assetId={category.cover_asset_id} image={current} position={category.cover_position}
        className={actionClass} error={error?.field === "cover_preset" ? error.message : null} clearError={() => setError(null)}
        onSave={save} />}
      {hasPresentation && <CategoryHeaderComments categoryId={category.id} canEdit={editable} className={actionClass} />}
      {editable && <CategoryMemberAccess category={category} grantsDisabled={grantsDisabled} className={actionClass} />}
    </div>}
    {error?.field === "icon" && <p role="alert" className="mb-2 text-sm text-destructive">{error.message}</p>}
  </>
}