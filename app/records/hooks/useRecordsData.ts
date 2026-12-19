import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react"
import { getRecordCategories, getRecords, updateRecordCategory, RecordCategory, RecordItem } from "../actions"
import type { SaveRecordProperty } from "../lib/record-properties"
import { saveRecordDocument } from "../lib/record-document-save"
import type { ValidatedTemplateField } from "../lib/template-validation"
import { toast } from "sonner"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import { getDemoRecords, demoRecordsReadOnly } from "@/lib/demo-data/records"
import { useOptionalSite } from "@/app/context/SiteContext"
import type { SaveSidebarOrder } from "../lib/sidebar-category-order"
import type { CategoryAppearance } from "../lib/category-presentation"

export function useRecordsData(siteId?: string) {
  const isSiteLoading = Boolean(useOptionalSite()?.isLoading)
  const requestIdRef = useRef(0)
  const activeSite = useRef<string | undefined>(undefined)
  const siteGeneration = useRef(0)
  const categoryRead = useRef(0)
  const [categories, setCategories] = useState<RecordCategory[]>([])
  const latestCategories = useRef(categories)
  useLayoutEffect(() => { latestCategories.current = categories }, [categories])
  const [records, setRecords] = useState<RecordItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadedSiteId, setLoadedSiteId] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useLayoutEffect(() => {
    activeSite.current = isSiteLoading ? undefined : siteId
    return () => {
      activeSite.current = undefined
      siteGeneration.current += 1
      requestIdRef.current += 1
    }
  }, [siteId, isSiteLoading])

  const fetchData = useCallback(async () => {
    if (!siteId || activeSite.current !== siteId) return
    const requestId = ++requestIdRef.current
    const categoryRequest = ++categoryRead.current
    try {
      if (isKnownDemoSite(siteId)) {
        const demo = getDemoRecords(siteId)
        setLoadedSiteId(siteId)
        setCategories(demo.categories)
        setRecords(demo.records)
        setError(null)
        return
      }
      const [catsRes, recsRes] = await Promise.all([
        getRecordCategories(siteId),
        getRecords(siteId)
      ])

      if (requestId !== requestIdRef.current) return
      setLoadedSiteId(siteId)
      setError(catsRes.error || recsRes.error || null)

      if (categoryRequest === categoryRead.current) {
        if (catsRes.error) { setCategories([]); toast.error(catsRes.error) }
        else setCategories(catsRes.categories || [])
      }

      if (recsRes.error) { setRecords([]); toast.error(recsRes.error) }
      else setRecords(recsRes.records || [])
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setLoadedSiteId(siteId)
      if (categoryRequest === categoryRead.current) setCategories([])
      setRecords([])
      setError("Unable to load records. Please retry.")
      console.error(error)
      toast.error("Failed to load records")
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false)
    }
  }, [siteId])

  const saveRecordProperty: SaveRecordProperty = async (record, updates) => {
    if (isKnownDemoSite(record.site_id)) return { error: demoRecordsReadOnly }
    if (record.record_can_edit === false) return { error: "This document is read-only." }
    if (record.site_id !== activeSite.current) return { error: "The active site has changed." }
    const result = await saveRecordDocument(record, updates)
    if (record.site_id !== activeSite.current) return { error: "The active site has changed." }
    if ("error" in result) {
      if (result.conflict) await fetchData()
      return record.site_id === activeSite.current ? result : { error: "The active site has changed." }
    }
    const saved = result.record
    setRecords(current => current.map(item =>
      item.site_id === record.site_id && item.id === record.id
        && (item.updated_at === record.updated_at || item.updated_at === result.previousVersion)
        ? saved
        : item,
    ))
    return {}
  }

  const saveCategory = async (category: RecordCategory, updates: Partial<RecordCategory>) => {
    if (isKnownDemoSite(category.site_id)) return { error: demoRecordsReadOnly }
    if (category.site_id !== activeSite.current) return { error: "The active site has changed." }
    const result = await updateRecordCategory(category.id, updates, category.updated_at)
    if (category.site_id !== activeSite.current) return { error: "The active site has changed." }
    if (result.category || result.conflict) await fetchData()
    return category.site_id === activeSite.current ? result : { error: "The active site has changed." }
  }

  const addTableProperty = (category: RecordCategory, field: ValidatedTemplateField) => saveCategory(category, {
    template_fields: [...(category.template_fields ?? []), field],
  })
  const saveCategoryMarkdown = (category: RecordCategory, markdown: string) => saveCategory(category, {
    content_markdown: markdown.trim() ? markdown : null,
  })
  const saveCategoryAppearance = (category: RecordCategory, changes: CategoryAppearance) =>
    saveCategory(category, changes)

  const reorderCategories: SaveSidebarOrder = async (site, parent, expected, ordered) => {
    const changedSite = { error: "The active site has changed." }
    if (activeSite.current !== site) return changedSite
    if (isKnownDemoSite(site)) return { error: demoRecordsReadOnly }
    const { saveRecordCategoryOrder } = await import("../category-order-actions")
    if (activeSite.current !== site) return changedSite
    const result = await saveRecordCategoryOrder(site, parent, expected, ordered)
    if (activeSite.current !== site) return changedSite
    const positions = new Map(result.positions?.map(p => [p.id, p]))
    // Don't advance an old template's version after a concurrent edit. Only
    // reread categories on a conflict; the ordinary drop patches its RPC receipt.
    if (result.conflict || latestCategories.current.some(c => positions.has(c.id) && positions.get(c.id)?.previous_updated_at !== c.updated_at)) {
      const request = ++categoryRead.current
      const fresh = await getRecordCategories(site)
      if (activeSite.current !== site) return changedSite
      if (fresh.error) return { error: "Unable to refresh the category order. Reload Records before reordering again." }
      if (categoryRead.current === request) setCategories(fresh.categories ?? [])
    } else if (!result.error && positions.size) {
      ++categoryRead.current
      setCategories(current => current.map(c => {
        const p = positions.get(c.id)
        return p && c.site_id === site && c.updated_at === p.previous_updated_at ? { ...c, sidebar_position: p.sidebar_position, updated_at: p.updated_at } : c
      }))
    }
    return result
  }

  const reparentCategory = async (category: RecordCategory, parent: RecordCategory): Promise<{ error?: string }> => {
    const site = category.site_id, generation = siteGeneration.current
    const inScope = () => site === activeSite.current && generation === siteGeneration.current
    const changedSite = { error: "The active site has changed." }
    if (!site || !inScope() || parent.site_id !== site || site !== siteId) return changedSite
    if (isKnownDemoSite(site)) return { error: demoRecordsReadOnly }
    try {
      const { saveRecordCategoryParent } = await import("../category-order-actions")
      if (!inScope()) return changedSite
      const result = await saveRecordCategoryParent(site, category.id, parent.id, category.updated_at, parent.updated_at)
      if (!inScope()) return changedSite
      if (result.error && !result.conflict) return { error: result.error }
      // A move may have raced an edit to another ancestor. Reload the category
      // tree, not records, without grafting fresh versions onto stale templates.
      const request = ++categoryRead.current
      const fresh = await getRecordCategories(site)
      if (!inScope()) return changedSite
      if (fresh.error || !fresh.categories) return { error: result.error || "Category moved, but the tree could not be refreshed. Reload Records." }
      if (request === categoryRead.current) setCategories(fresh.categories)
      return result.error ? { error: result.error } : {}
    } catch {
      return inScope() ? { error: "Unable to confirm the category tree. Reload Records before moving again." } : changedSite
    }
  }

  useEffect(() => {
    if (isSiteLoading || !siteId) return
    let active = true
    queueMicrotask(() => { if (active) void fetchData() })
    return () => { active = false }
  }, [siteId, isSiteLoading, fetchData])

  return {
    categories: siteId && loadedSiteId === siteId && !isSiteLoading ? categories : [],
    records: siteId && loadedSiteId === siteId && !isSiteLoading ? records : [],
    isLoading: isSiteLoading || (!!siteId && (loadedSiteId !== siteId || isLoading)),
    error: loadedSiteId === siteId ? error : null,
    refreshData: fetchData,
    saveRecordProperty,
    addTableProperty,
    saveCategoryMarkdown,
    saveCategoryAppearance,
    reorderCategories,
    reparentCategory,
  }
}