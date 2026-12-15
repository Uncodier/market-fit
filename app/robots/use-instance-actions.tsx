import { useEffect, useCallback } from "react"

import { createClient } from "@/lib/supabase/client"

import { shouldIgnoreInstanceTabChange, sortRobotInstances } from "@/lib/navigation/robots-instance"

import type { useInstanceCreation } from "./use-instance-creation"

export function useInstanceActions(input: ReturnType<typeof useInstanceCreation>) {
  const { lastTabSelectionTimeRef, selectedInstanceId, selectedInstanceParam, tabInstances, isLoadingRobots, setLocalSelectedInstanceId, searchParams, router, getInstanceById, maxVisibleTabs, currentSite, refreshRobots, toast, allInstances, setPendingInstanceId, setShouldAutoConvertTab, tabsContainerRef, setMaxVisibleTabs, setContainerWidth } = input
  const headerVisible = !input.isMobile && searchParams.get("artifact") !== "true"

  // Function to handle instance tab change
  const handleTabChange = (newInstance: string) => {
    lastTabSelectionTimeRef.current[newInstance] = Date.now()
    if (
      shouldIgnoreInstanceTabChange({
        nextId: newInstance,
        currentId: selectedInstanceId,
        requestedId: selectedInstanceParam,
        instanceIds: tabInstances.map((inst) => inst.id),
        isLoading: isLoadingRobots,
      })
    ) {
      return
    }
    if (newInstance === 'new') {
      // Reset to new makina mode
      setLocalSelectedInstanceId(null)
      const currentParams = new URLSearchParams(searchParams.toString())
      currentParams.set('instance', 'new')
      currentParams.delete('name')
      // Clear artifact and tab state when changing instances
      currentParams.delete('artifact')
      currentParams.delete('screen')
      currentParams.delete('tab')
      router.push(`/robots?${currentParams.toString()}`)
    } else {
      // Set the selected instance
      setLocalSelectedInstanceId(newInstance)
      const currentParams = new URLSearchParams(searchParams.toString())
      currentParams.set('instance', newInstance)
      
      // Clear artifact and tab state when changing instances
      currentParams.delete('artifact')
      currentParams.delete('screen')
      currentParams.delete('tab')
      
      const instance = getInstanceById(newInstance)
      if (instance) {
        const displayName = instance.requirement_title ? instance.requirement_title : (instance.name || `ag-${instance.id.slice(-4)}`)
        currentParams.set('name', displayName)
      } else {
        currentParams.delete('name')
      }
      
      router.push(`/robots?${currentParams.toString()}`)
    }
  }

  // Function to handle tab change from overflow menu (hidden tabs)
  // Updates updated_at so the tab moves to the top, and moves last visible to top of hidden
  const handleTabChangeFromOverflow = async (newInstance: string) => {
    if (newInstance === 'new') {
      handleTabChange(newInstance)
      return
    }

    try {
      const supabase = createClient()
      const now = new Date()
      
      // Get current sorted instances to find the last visible one
      const sortedInstances = sortRobotInstances(tabInstances)
      
      const showNewMakinaTab = tabInstances.length === 0 || isLoadingRobots
      const effectiveMaxTabs = showNewMakinaTab ? Math.max(1, maxVisibleTabs - 1) : Math.max(1, maxVisibleTabs)
      const totalTabs = sortedInstances.length
      const needsOverflow = totalTabs > effectiveMaxTabs
      
      const selectedInstanceIndex = sortedInstances.findIndex(inst => inst.id === selectedInstanceId)
      
      let visibleInstances: typeof sortedInstances = []
      let hiddenInstances: typeof sortedInstances = []
      
      if (!needsOverflow) {
        visibleInstances = sortedInstances
        hiddenInstances = []
      } else {
        if (selectedInstanceIndex === -1 || selectedInstanceIndex < effectiveMaxTabs) {
          visibleInstances = sortedInstances.slice(0, effectiveMaxTabs)
          hiddenInstances = sortedInstances.slice(effectiveMaxTabs)
        } else {
          visibleInstances = [
            ...sortedInstances.slice(0, effectiveMaxTabs - 1),
            sortedInstances[selectedInstanceIndex]
          ]
          hiddenInstances = [
            ...sortedInstances.slice(effectiveMaxTabs - 1, selectedInstanceIndex),
            ...sortedInstances.slice(selectedInstanceIndex + 1)
          ]
        }
      }
      
      // 1. Update selected instance's updated_at to now (moves to first position)
      await supabase
        .from('remote_instances')
        .update({ updated_at: now.toISOString() })
        .eq('id', newInstance)
      
      // 2. If there's a last visible tab, move it to the top of hidden list
      // by setting its updated_at to just before now (but after all other hidden tabs)
      if (visibleInstances.length > 0 && hiddenInstances.length > 0) {
        const lastVisibleInstance = visibleInstances[visibleInstances.length - 1]
        
        // Get the most recent updated_at from hidden instances (excluding the one we just selected)
        const otherHiddenInstances = hiddenInstances.filter(inst => inst.id !== newInstance)
        if (otherHiddenInstances.length > 0) {
          const mostRecentHiddenTime = Math.max(
            ...otherHiddenInstances.map(inst => 
              new Date(inst.updated_at || inst.created_at || 0).getTime()
            )
          )
          
          // Set last visible to be just after the most recent hidden (but before now)
          // This puts it at the top of hidden list
          const newTimeForLastVisible = new Date(mostRecentHiddenTime + 1).toISOString()
          
          await supabase
            .from('remote_instances')
            .update({ updated_at: newTimeForLastVisible })
            .eq('id', lastVisibleInstance.id)
        } else {
          // If no other hidden instances, just set it to a time slightly before now
          const timeBeforeNow = new Date(now.getTime() - 1000).toISOString()
          await supabase
            .from('remote_instances')
            .update({ updated_at: timeBeforeNow })
            .eq('id', lastVisibleInstance.id)
        }
      }
      
      // Refresh robots to reflect the updated order
      if (currentSite?.id) {
        await refreshRobots(currentSite.id)
      }
    } catch (error) {
      console.error('Error updating instance updated_at:', error)
    }

    // Then handle the tab change normally
    handleTabChange(newInstance)
  }

  const handleArchiveInstance = async (instance: { id: string; name: string }) => {
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from("remote_instances")
        .update({ is_archived: true, updated_at: new Date().toISOString() })
        .eq("id", instance.id)

      if (error) throw error

      if (selectedInstanceId === instance.id) {
        const nextInstance = sortRobotInstances(
          tabInstances.filter((candidate) => candidate.id !== instance.id),
        )[0]
        handleTabChange(nextInstance?.id || "new")
      }

      await refreshRobots(currentSite?.id)
      toast({
        title: "Instance archived",
        description: `${instance.name} was moved out of the open tabs.`,
      })
    } catch (error) {
      console.error("Error archiving instance:", error)
      toast({
        title: "Could not archive instance",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      })
    }
  }

  const handleOpenFromBrowser = async (instanceId: string) => {
    const instance = allInstances.find((candidate) => candidate.id === instanceId)
    if (instance?.is_archived) {
      const supabase = createClient()
      const { error } = await supabase
        .from("remote_instances")
        .update({ is_archived: false, updated_at: new Date().toISOString() })
        .eq("id", instanceId)

      if (error) {
        toast({
          title: "Could not open instance",
          description: error.message,
          variant: "destructive",
        })
        return
      }

      await refreshRobots(currentSite?.id)
      setLocalSelectedInstanceId(instanceId)

      const params = new URLSearchParams(searchParams.toString())
      params.set("instance", instanceId)
      params.set(
        "name",
        instance.requirement_title || instance.name || `ag-${instance.id.slice(-4)}`,
      )
      params.delete("artifact")
      params.delete("screen")
      params.delete("tab")
      router.push(`/robots?${params.toString()}`)
      return
    }

    await handleTabChangeFromOverflow(instanceId)
  }

  // Function to enable auto-conversion when a new instance is created
  const handleNewInstanceCreated = useCallback((instanceId: string) => {
    // Immediately update local state and URL to reflect the new instance
    setLocalSelectedInstanceId(instanceId)
    // Update URL to reflect the new instance selection
    const currentParams = new URLSearchParams(searchParams.toString())
    currentParams.set('instance', instanceId)
    // We don't have the full instance object here easily, but the title effect will catch it
    // Still, try to clear the old name
    currentParams.delete('name')
    const embeddedHelp = currentParams.get('artifact') === 'true' && currentParams.get('help') === 'true'
    if (embeddedHelp) {
      currentParams.delete('instance_id')
      currentParams.delete('instanceId')
    } else currentParams.delete('artifact')
    currentParams.delete('screen')
    currentParams.delete('tab')
    const href = `/robots?${currentParams.toString()}`
    if (embeddedHelp) {
      // Help mounts only after the URL and exact RLS row agree. No new-tab handoff.
      router.replace(href, { scroll: false })
      return
    }
    router.replace(href)
    // Keep Realtime enabled so INSERT/UPDATE events can populate the new instance
    setPendingInstanceId(instanceId)
    setShouldAutoConvertTab(true)
  }, [searchParams, router, setLocalSelectedInstanceId, setPendingInstanceId, setShouldAutoConvertTab])

  // Only a mounted desktop header needs a width estimate. Missing or CSS-hidden
  // containers remain unmeasured; never poll for a header on mobile or in an embed.
  useEffect(() => {
    const container = tabsContainerRef.current
    if (!headerVisible || !container) return
    const measure = () => {
      const width = container.clientWidth
      // Allow 44px for Create, 80px for overflow, two 8px gaps and a 16px buffer.
      setMaxVisibleTabs(width > 0 ? Math.max(1, Math.floor((width - 156) / 150)) : Infinity)
      setContainerWidth(window.innerWidth)
    }
    measure()
    let pending: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(pending)
      pending = setTimeout(measure, 150)
    })
    observer.observe(container)
    return () => {
      clearTimeout(pending)
      observer.disconnect()
    }
  }, [headerVisible, currentSite?.id, input.siteChangeKey, tabsContainerRef, setMaxVisibleTabs, setContainerWidth])
  return { ...input, handleTabChange, handleTabChangeFromOverflow, handleArchiveInstance, handleOpenFromBrowser, handleNewInstanceCreated }
}
