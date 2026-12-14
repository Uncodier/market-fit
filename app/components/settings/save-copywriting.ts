import { toast } from "sonner"
import { type SiteFormValues } from "./form-schema"
import { createClient } from "@/lib/supabase/client"
import { copywritingService } from "../../context/copywriting-actions"

import { type SaveOptions } from "./save-settings-shared"

// Partial save handler for Copywriting section - saves only to copywriting table
export const handleSaveCopywriting = async (data: SiteFormValues, options: SaveOptions) => {
  const { currentSite, setIsSaving } = options

  if (!currentSite || !Array.isArray(data.copywriting)) return false

  try {
    setIsSaving(true)
    const { data: { user }, error } = await createClient().auth.getUser()
    if (error || !user) {
      toast.error("Please log in to save copywriting data")
      return false
    }
    const result = await copywritingService.syncCopywritingItems(currentSite.id, user.id, data.copywriting)
    if (!result.success) {
      toast.error(`Failed to save copywriting data: ${result.error}`)
      return false
    }
    toast.success("Copywriting saved successfully")
    return true
  } catch {
    toast.error("Failed to save copywriting data")
    return false
  } finally {
    setIsSaving(false)
  }
}
