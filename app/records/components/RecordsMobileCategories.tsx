import { useState } from "react"
import { Button } from "@/app/components/ui/button"
import { PanelLeftOpen } from "@/app/components/ui/icons"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/app/components/ui/sheet"
import { useLocalization } from "@/app/context/LocalizationContext"
import { RecordsSidebar, type RecordsSidebarProps } from "./RecordsSidebar"

export function RecordsMobileCategories(props: Omit<RecordsSidebarProps, "isCollapsed">) {
  const [open, setOpen] = useState(false)
  const { t } = useLocalization()
  const title = t("applications.collections") || "Collections"
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild>
      <Button variant="ghost" size="icon" aria-label={title} className="h-8 w-8 shrink-0">
        <PanelLeftOpen aria-hidden className="size-4" />
      </Button>
    </SheetTrigger>
    <SheetContent side="left" aria-describedby={undefined} closeLabel={t("common.close") || "Close"}
      className="w-[min(90vw,319px)] p-0 pt-10">
      <SheetTitle className="sr-only">{title}</SheetTitle>
      <RecordsSidebar {...props} isCollapsed={false}
        onSelectCategory={(id, relation) => { setOpen(false); props.onSelectCategory(id, relation) }}
        onCreateCategory={() => { setOpen(false); props.onCreateCategory?.() }}
        onEditTemplate={category => { setOpen(false); props.onEditTemplate?.(category) }}
        onOpenTrash={props.onOpenTrash && (action => { setOpen(false); props.onOpenTrash?.(action) })} />
    </SheetContent>
  </Sheet>
}