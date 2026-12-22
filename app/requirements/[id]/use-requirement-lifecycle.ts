"use client"

import { useEffect, useEffectEvent } from "react"
import { markdownToHTML } from "../utils"

import type { RequirementState } from "./use-requirement-state"
export function useRequirementLifecycle(state: RequirementState, loadRequirement: () => Promise<void>, handleBuildRequirement: () => Promise<void>) {
  const { params, user, isAuthLoading, requirement, setIsLoading, isBuilding, setError, hasRequirementStatus, setUnsavedChanges, pendingSegmentChanges, setPendingSegmentChanges, editForm, editor } = state
  const loadCurrent = useEffectEvent(loadRequirement)
  // Load requirement data
  useEffect(() => {
    if (params.id && user) {
      void loadCurrent()
    } else if (!isAuthLoading && !user) {
      // If we're not loading auth and there's no user, show auth error
      setError("You must be signed in to view requirements")
      setIsLoading(false)
    }
  }, [params.id, user, isAuthLoading, setError, setIsLoading])

  // Hydrating the document must not look like a user edit or block reopening.
  const instructions = requirement?.instructions
  useEffect(() => {
    if (editor && instructions !== undefined) editor.commands.setContent(markdownToHTML(instructions), { emitUpdate: false })
  }, [editor, requirement?.id, instructions])

  // Update the page title when requirement is loaded
  useEffect(() => {
    if (requirement) {
      document.title = `${requirement.title} | Requirements`
      
      // Emit a custom event to update the breadcrumb with requirement title
      const event = new CustomEvent('breadcrumb:update', {
        detail: {
          title: requirement.title,
          path: `/requirements/${requirement.id}`,
          section: 'requirements'
        }
      })
      
      setTimeout(() => {
        window.dispatchEvent(event)
      }, 0)
    }
    
    return () => {
      document.title = 'Requirements | Market Fit'
    }
  }, [requirement])

  // Add listener for segment changes
  useEffect(() => {
    const handleSegmentChanges = (event: CustomEvent) => {
      if (event.detail) {
        console.log("Segment changes detected:", event.detail);
        setPendingSegmentChanges({
          pendingSegments: event.detail.pendingSegments || [],
          removedSegmentIds: event.detail.removedSegmentIds || []
        });
        setUnsavedChanges(true);
      }
    };
    
    window.addEventListener('requirement:segment-changes', handleSegmentChanges as EventListener);
    
    return () => {
      window.removeEventListener('requirement:segment-changes', handleSegmentChanges as EventListener);
    };
  }, [setPendingSegmentChanges, setUnsavedChanges]);

  // Check for unsaved changes when form values change
  useEffect(() => {
    if (requirement) {
      const hasFormChanges = 
        editForm.title !== (requirement.title || '') ||
        editForm.description !== (requirement.description || '') ||
        editForm.outsourceInstructions !== (requirement.instructions || '') ||
        editForm.type !== (requirement.type || 'task') ||
        editForm.priority !== (requirement.priority || 'medium') ||
        editForm.status !== (requirement.status || 'backlog') ||
        editForm.completionStatus !== (requirement.completionStatus || 'pending') ||
        editForm.campaign_id !== (requirement.campaign_id || '') ||
        editForm.campaignValue?.mode === 'create' ||
        editForm.source !== (requirement.source || '') ||
        editForm.budget !== requirement.budget;
      
      setUnsavedChanges(hasFormChanges || pendingSegmentChanges !== null);
    }
  }, [editForm, pendingSegmentChanges, requirement, setUnsavedChanges]);

  // Reset unsaved changes after successful save
  useEffect(() => {
    const handleRequirementSaved = () => {
      setUnsavedChanges(false);
      setPendingSegmentChanges(null);
    };
    
    window.addEventListener('requirement:saved', handleRequirementSaved);
    
    return () => {
      window.removeEventListener('requirement:saved', handleRequirementSaved);
    };
  }, [setPendingSegmentChanges, setUnsavedChanges]);


  useEffect(() => {
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('requirement:update', {
        detail: {
          id: params.id,
          isBuilding,
          hasRequirementStatus
        }
      }));
    }, 0);
  }, [params.id, isBuilding, hasRequirementStatus]);

  // Listen for build trigger from TopBarActions
  useEffect(() => {
    const handleBuildTrigger = () => {
      handleBuildRequirement();
    };
    
    window.addEventListener('requirement:build-trigger', handleBuildTrigger);
    
    return () => {
      window.removeEventListener('requirement:build-trigger', handleBuildTrigger);
    };
  }, [handleBuildRequirement]);

}
