import { createElement, useMemo, type ReactNode } from "react"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { FileText } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { RecordCategory } from "../actions"
import { groupSidebarCategories } from "../lib/sidebar-category-order"
import { getCategoryIconComponent, isEmojiIcon } from "./category-icon"

type Props = {
  category: RecordCategory
  categories: RecordCategory[]
  query: string
  onOpen: () => void
  tools?: ReactNode
  notes?: ReactNode
}

export function RecordCategoryDocumentHeader({ category, categories, query, onOpen, tools, notes }: Props) {
  const { t } = useLocalization()
  const pages = useMemo(() => groupSidebarCategories(categories.filter(c =>
    c.site_id === category.site_id && c.parent_category_id === category.id && c.id !== category.id,
  )).get(category.id) ?? [], [categories, category.id, category.site_id])
  const label = t("records.category.pages") || "Pages"

  return <header className="w-full min-w-0 shrink-0 [container-type:inline-size]">
    <div className={`mx-auto w-full max-w-[49rem] px-4 pb-4 md:px-8 ${category.cover_asset_id || category.cover_preset ? "" : "pt-12 md:pt-20"}`}>
    {tools}
    <h1 className="whitespace-pre-wrap text-[2rem] font-bold leading-[1.17] tracking-[-0.035em] [overflow-wrap:anywhere] md:text-[2.5rem]">{category.name}</h1>
    {notes}
    {pages.length > 0 && <nav aria-label={label} className="mt-8">
      <h2 className="mb-2 text-lg font-semibold">{label}</h2>
      <ul className="space-y-0.5">
        {pages.map(page => {
          const params = new URLSearchParams(query)
          params.delete("property")
          params.set("category", page.id)
          return <li key={page.id}>
            <NavigationLink href={`/records?${params}`} scroll={false} onNavigate={onOpen}
              className="-mx-1 flex w-fit max-w-full items-start gap-2 rounded px-1 py-1 font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <span aria-hidden="true" className="flex h-6 w-5 shrink-0 items-center justify-center text-muted-foreground">
                {isEmojiIcon(page.icon) ? page.icon : createElement(getCategoryIconComponent(page.icon) ?? FileText, { className: "size-[18px]" })}
              </span>
              <span className="min-w-0 whitespace-pre-wrap underline decoration-border underline-offset-4 [overflow-wrap:anywhere]">{page.name}</span>
            </NavigationLink>
          </li>
        })}
      </ul>
    </nav>}
    </div>
  </header>
}