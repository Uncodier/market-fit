"use client"

import { useFormContext } from "react-hook-form"
import { useState, useEffect, useRef } from "react"
import { useLocalization } from "../../context/LocalizationContext"
import { type SiteFormValues } from "./form-schema"

import { toast } from "sonner"
import { copywritingService } from "../../context/copywriting-actions"

import { useSite } from "../../context/SiteContext"
import { FileText, MessageCircle, Mail, Phone, Megaphone, Edit } from "../ui/icons"

type CopywritingItem = NonNullable<SiteFormValues["copywriting"]>[number]

export interface CopywritingSectionProps {
  active: boolean
  onSave?: () => Promise<boolean>
}

// Copy types with simple structure
const copyTypes = [
  { value: "tweet", label: "Tweet", icon: MessageCircle },
  { value: "cold_email", label: "Cold Email", icon: Mail },
  { value: "cold_call", label: "Cold Call Script", icon: Phone },
  { value: "sales_pitch", label: "Sales Pitch", icon: Megaphone },
  { value: "follow_up_email", label: "Follow-up Email", icon: Mail },
  { value: "nurture_email", label: "Nurture Email", icon: Mail },
  { value: "linkedin_message", label: "LinkedIn Message", icon: MessageCircle },
  { value: "ad_copy", label: "Ad Copy", icon: Megaphone },
  { value: "facebook_ad", label: "Facebook Ad", icon: Megaphone },
  { value: "google_ad", label: "Google Ad", icon: Megaphone },
  { value: "landing_page", label: "Landing Page", icon: FileText },
  { value: "email_subject", label: "Email Subject", icon: Mail },
  { value: "newsletter", label: "Newsletter", icon: Mail },
  { value: "blog_post", label: "Blog Post", icon: FileText },
  { value: "case_study", label: "Case Study", icon: FileText },
  { value: "testimonial", label: "Testimonial", icon: MessageCircle },
  { value: "tagline", label: "Tagline", icon: Edit },
  { value: "slogan", label: "Slogan", icon: Edit },
  { value: "product_description", label: "Product Description", icon: Edit },
  { value: "call_to_action", label: "Call to Action", icon: Megaphone },
  { value: "social_post", label: "Social Media Post", icon: MessageCircle },
  { value: "instagram_post", label: "Instagram Post", icon: MessageCircle },
  { value: "instagram_story", label: "Instagram Story", icon: MessageCircle },
  { value: "video_script", label: "Video Script", icon: FileText },
  { value: "webinar_script", label: "Webinar Script", icon: FileText },
  { value: "press_release", label: "Press Release", icon: FileText },
  { value: "proposal", label: "Proposal", icon: FileText },
  { value: "objection_handling", label: "Objection Handling", icon: MessageCircle },
  { value: "faq", label: "FAQ", icon: MessageCircle },
  { value: "blurb", label: "Blurb", icon: FileText },
  { value: "other", label: "Other", icon: FileText }
]

export function useCopywritingSection({ active, onSave }: CopywritingSectionProps) {
  const { t } = useLocalization()
  const form = useFormContext<SiteFormValues>()
  const { currentSite } = useSite()
  const [copywritingList, setCopywritingList] = useState<CopywritingItem[]>([])
  const siteId = currentSite?.id
  const { setValue } = form
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState<{ siteId: string; attempt: number; ok: boolean } | null>(null)
  const settled = load && load.siteId === siteId && load.attempt === attempt
  const hasLoaded = Boolean(active && settled && load.ok)
  const loadFailed = Boolean(settled && !load.ok)
  const [savingCard, setSavingCard] = useState<number | null>(null)
  const [expandedItems, setExpandedItems] = useState<Set<number>>(new Set())
  const session = useRef(0)

  useEffect(() => {
    if (!active || !siteId) return
    const token = ++session.current
    const read = async () => {
      try {
        const result = await copywritingService.getCopywritingItems(siteId)
        if (token !== session.current) return
        if (!result.success || !result.data) throw new Error("Copywriting unavailable")
        const items = result.data.map(item => ({ ...item, tags: item.tags ?? [], status: item.status ?? "draft" as const }))
        setCopywritingList(items)
        setValue("copywriting", items)
        setExpandedItems(new Set())
        setLoad({ siteId, attempt, ok: true })
      } catch {
        if (token === session.current) setLoad({ siteId, attempt, ok: false })
      }
    }
    void read()
    return () => {
      session.current = token + 1
      setLoad(null)
    }
  }, [active, siteId, attempt, setValue])

  const retry = () => setAttempt(value => value + 1)

  // Emit copywriting items update event whenever list changes
  useEffect(() => {
    if (active) {
      const copywritingData = (hasLoaded ? copywritingList : []).map((item, index) => ({
        id: `copywriting-item-${index}`,
        title: item.title || `Copy ${index + 1}`,
      }));
      
      window.dispatchEvent(new CustomEvent('copywritingUpdated', { 
        detail: copywritingData 
      }));
    }
  }, [active, hasLoaded, copywritingList])

  // Sync copywriting list when form values change (but only after initial load)
  useEffect(() => {
    if (!hasLoaded) return
    
    const subscription = form.watch((value, { name }) => {
      if (name === 'copywriting' && value.copywriting && Array.isArray(value.copywriting)) {
        setCopywritingList(form.getValues("copywriting") ?? [])
      }
    })
    
    return () => subscription.unsubscribe()
  }, [form, hasLoaded])

  // Add new copywriting item
  const addCopywritingItem = () => {
    if (!hasLoaded || savingCard !== null) return
    const newItem: CopywritingItem = {
      title: "",
      content: "",
      copy_type: "other",
      target_audience: "",
      use_case: "",
      notes: "",
      tags: [],
      status: "draft"
    }
    const newList = [newItem, ...copywritingList]
    
    setCopywritingList(newList)
    form.setValue("copywriting", newList)
    
    // Expand the new item automatically
    setExpandedItems(prev => new Set([0, ...Array.from(prev).map(i => i + 1)]))
  }

  // Remove copywriting item
  const removeCopywritingItem = async (index: number) => {
    if (!hasLoaded || !siteId || savingCard !== null) return
    const id = copywritingList[index]?.id
    if (id) {
      const token = session.current
      setSavingCard(index)
      try {
        const result = await copywritingService.deleteCopywritingItem(siteId, id)
        if (token !== session.current) return
        if (!result.success) {
          toast.error("Could not remove this copywriting item")
          return
        }
      } finally {
        setSavingCard(null)
      }
    }
    const newList = copywritingList.filter((_, i) => i !== index)
    setCopywritingList(newList)
    form.setValue("copywriting", newList)
    
    // Update expanded items indices
    const newExpanded = new Set<number>()
    expandedItems.forEach(expandedIndex => {
      if (expandedIndex < index) {
        newExpanded.add(expandedIndex)
      } else if (expandedIndex > index) {
        newExpanded.add(expandedIndex - 1)
      }
      // Skip the removed index
    })
    setExpandedItems(newExpanded)
  }

  // Update copywriting item
  const updateCopywritingItem = (index: number, field: keyof CopywritingItem, value: string) => {
    if (!hasLoaded || savingCard !== null) return
    const newList = copywritingList.map((item, i) => i === index ? { ...item, [field]: value } : item)
    setCopywritingList(newList)
    form.setValue("copywriting", newList)
  }

  // Toggle expanded state for an item
  const toggleExpanded = (index: number) => {
    const newExpanded = new Set(expandedItems)
    if (newExpanded.has(index)) {
      newExpanded.delete(index)
    } else {
      newExpanded.add(index)
    }
    setExpandedItems(newExpanded)
  }

  // Save individual copywriting item
  const handleSaveCopywritingItem = async (index: number) => {
    if (!hasLoaded || savingCard !== null || !onSave) return
    const token = session.current
    try {
      setSavingCard(index)
      // Trigger form validation for this specific copywriting field
      const isValid = await form.trigger(`copywriting.${index}`)
      
      if (!isValid) {
        toast.error("Please fix validation errors before saving")
        return
      }

      if (token !== session.current) return
      // Reload after persistence so newly inserted cards have IDs for explicit removal.
      if (await onSave() && token === session.current) retry()
    } catch (error) {
      toast.error("Error saving copywriting item")
      console.error("Save error:", error)
    } finally {
      setSavingCard(null)
    }
  }

  return {
    active, onSave, t, form, copywritingList,
    isLoading: !hasLoaded && !loadFailed, loadFailed, retry, savingCard, expandedItems, addCopywritingItem, removeCopywritingItem,
    updateCopywritingItem, toggleExpanded, handleSaveCopywritingItem, copyTypes,
  }
}
