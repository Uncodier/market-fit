import { ToolbarSelectionCount } from "@/app/components/ui/toolbar-selection-count"
import { Button } from "@/app/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { ChevronDown, Loader, Tag, Trash2, Folder } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { MobileFiltersDrawer } from "@/app/components/ui/mobile-filters-drawer"
import type { RecordCategory, RecordItem } from "../actions"
import { RecordsExportDialog } from "./RecordsExportDialog"
import { RECORD_STATUS_OPTIONS, recordStatusLabel } from "../lib/record-status"

interface Props {
  siteId: string | undefined
  records: RecordItem[]
  selectedRecords: Set<string>
  setSelectedRecords: (value: Set<string>) => void
  isBulkActionLoading: boolean
  categories: RecordCategory[]
  handleBulkStatusChange: (value: string) => void
  handleBulkCategoryChange: (value: string) => void
  handleBulkDelete: () => void
}

export function RecordsBulkToolbar({ siteId, records, selectedRecords, setSelectedRecords, isBulkActionLoading,
  categories, handleBulkStatusChange, handleBulkCategoryChange, handleBulkDelete }: Props) {
  const { t } = useLocalization()
  return (
                <div data-toolbar-icon-actions className="flex min-w-0 flex-wrap items-center gap-3">
                  <ToolbarSelectionCount>
                    {selectedRecords.size} {t("records.bulk.selected") || "selected"}
                  </ToolbarSelectionCount>
                  <RecordsExportDialog {...{ siteId, records, categories, selectedRecords }} disabled={isBulkActionLoading} />
                  <MobileFiltersDrawer alwaysModal triggerText={t("records.bulk.chooseAction") || "Choose bulk action"}>
                  <span className="text-sm text-muted-foreground">
                    {t("records.bulk.chooseAction") || "Choose bulk action"}
                  </span>
                  <div className="flex min-w-0 flex-col gap-3 [&_button]:w-full [&_button]:justify-start">
                    <Button variant="ghost" size="sm" onClick={() => setSelectedRecords(new Set())} disabled={isBulkActionLoading}>
                      {t("records.bulk.cancel") || "Cancel"}
                    </Button>
                    
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="secondary" size="sm" className="h-9 gap-2 rounded-full px-4" disabled={isBulkActionLoading}>
                          <Tag className="h-4 w-4" />
                          <span>{t("records.bulk.changeStatus") || "Change Status"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {RECORD_STATUS_OPTIONS.map(status => (
                          <DropdownMenuItem key={status} onClick={() => handleBulkStatusChange(status)} className="capitalize">
                            {recordStatusLabel(status, t)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="secondary" size="sm" className="h-9 gap-2 rounded-full px-4" disabled={isBulkActionLoading}>
                          <Folder className="h-4 w-4" />
                          <span>{t("records.bulk.changeCategory") || "Change Category"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {categories.map(category => (
                          <DropdownMenuItem key={category.id} onClick={() => handleBulkCategoryChange(category.id)}>
                            {category.name}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <Button variant="secondary" size="sm" className="h-9 gap-2 rounded-full px-4 text-destructive hover:text-destructive" onClick={handleBulkDelete} disabled={isBulkActionLoading}>
                      {isBulkActionLoading ? <Loader className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      <span>{t("records.bulk.delete") || "Delete"}</span>
                    </Button>
                  </div>
                  </MobileFiltersDrawer>
                </div>
  )
}
