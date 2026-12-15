"use client"

import React, { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import TextAlign from "@tiptap/extension-text-align"
import HardBreak from "@tiptap/extension-hard-break"
import { markdownToHTML } from "@/app/content/utils"
import { createClient } from "@/lib/supabase/client"
import { startExperiment, stopExperiment, setExperimentStatus } from "../actions"
import { useSite } from "@/app/context/SiteContext"
import "../styles/editor.css"
import type { Experiment } from "./types"
import { ExperimentDetailView } from "./ExperimentDetailView"
import { ExperimentSkeleton } from "./ExperimentSkeleton"
import { handleExperimentSegmentChanges } from "./utils/experiment-operations"
import { htmlToMarkdown } from "./utils/editor-utils"

export default function ExperimentDetailPage(props: { params: Promise<{ id: string }> }) {
  const unwrappedParams = React.use(props.params);
  const router = useRouter()
  const { currentSite } = useSite()
  const [experiment, setExperiment] = useState<Experiment | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isActionLoading, setIsActionLoading] = useState(false)
  const [editedInstructions, setEditedInstructions] = useState('')
  const [unsavedChanges, setUnsavedChanges] = useState(false)
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    hypothesis: '',
    validations: ''
  })
  const [pendingSegmentChanges, setPendingSegmentChanges] = useState<{
    pendingSegments: Array<{id: string, name: string, participants: number}>,
    removedSegmentIds: string[]
  } | null>(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        hardBreak: false,
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      HardBreak.configure({
        keepMarks: true,
        HTMLAttributes: {
          class: 'markdown-line-break',
        },
      }),
    ],
    content: '',
    editable: true,
    editorProps: {
      attributes: {
        class: 'prose prose-lg prose-headings:my-2 prose-p:my-2 prose-ul:my-2 h-full outline-none p-6 pt-4',
      },
    },
    onUpdate: ({ editor }) => {
      const content = editor.getText()
      setEditedInstructions(content)
      setUnsavedChanges(true)
      console.log('Content updated:', content)
    }
  })

  useEffect(() => {
    if (currentSite?.id && unwrappedParams.id) {
      loadExperiment()
    }
  }, [currentSite?.id, unwrappedParams.id])

  // Update editor content when experiment is loaded
  useEffect(() => {
    if (experiment && editor) {
      try {
        const formattedHTML = markdownToHTML(experiment.instructions || '')
        editor.commands.setContent(formattedHTML)
        setEditedInstructions(experiment.instructions || '')
        
        // Asegurar que el editor tenga el foco
        setTimeout(() => {
          editor.commands.focus()
        }, 300)
      } catch (error) {
        console.error("Error setting editor content:", error)
      }
    }
  }, [experiment, editor])

  // Update page title when experiment is loaded
  useEffect(() => {
    if (experiment) {
      document.title = `${experiment.name} | Experiments`
      
      const event = new CustomEvent('breadcrumb:update', {
        detail: {
          title: experiment.name,
          path: `/experiments/${experiment.id}`,
          section: 'experiments'
        }
      })
      
      setTimeout(() => {
        window.dispatchEvent(event)
      }, 0)
    }
    
    return () => {
      document.title = 'Experiments | Market Fit'
    }
  }, [experiment])

  useEffect(() => {
    if (experiment) {
      setEditForm({
        name: experiment.name || '',
        description: experiment.description || '',
        hypothesis: experiment.hypothesis || '',
        validations: experiment.validations || ''
      })
    }
  }, [experiment])

  // Add event listener for experiment:refresh
  useEffect(() => {
    const handleExperimentRefresh = () => {
      if (currentSite && unwrappedParams.id) {
        loadExperiment();
      }
    };

    window.addEventListener('experiment:refresh', handleExperimentRefresh);
    
    return () => {
      window.removeEventListener('experiment:refresh', handleExperimentRefresh);
    };
  }, [currentSite, unwrappedParams.id]);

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
    
    window.addEventListener('experiment:segment-changes', handleSegmentChanges as EventListener);
    
    return () => {
      window.removeEventListener('experiment:segment-changes', handleSegmentChanges as EventListener);
    };
  }, []);

  // Check for unsaved changes when form values change
  useEffect(() => {
    if (experiment) {
      const hasFormChanges = 
        editForm.name !== (experiment.name || '') ||
        editForm.description !== (experiment.description || '') ||
        editForm.hypothesis !== (experiment.hypothesis || '') ||
        editForm.validations !== (experiment.validations || '');
      
      const hasContentChanges = editedInstructions !== (experiment.instructions || '');
      
      setUnsavedChanges(hasFormChanges || hasContentChanges);
    }
  }, [editForm, editedInstructions, experiment]);

  // Reset unsaved changes after successful save
  useEffect(() => {
    const handleExperimentSaved = () => {
      setUnsavedChanges(false);
    };
    
    window.addEventListener('experiment:saved', handleExperimentSaved);
    
    return () => {
      window.removeEventListener('experiment:saved', handleExperimentSaved);
    };
  }, []);

  const loadExperiment = async () => {
    if (!currentSite || !unwrappedParams.id) return
    
    setIsLoading(true)
    try {
      const supabase = createClient()
      const { data: experimentData, error } = await supabase
        .from("experiments")
        .select(`
          id,
          name,
          description,
          instructions,
          status,
          start_date,
          end_date,
          conversion,
          roi,
          preview_url,
          hypothesis,
          campaign_id,
          site_id,
          experiment_segments (
            segment:segments (
              id,
              name
            ),
            participants
          ),
          validations
        `)
        .eq('id', unwrappedParams.id as string)
        .single()

      if (error) {
        console.error("Error fetching experiment:", error)
        toast.error("Failed to load experiment")
        router.push("/experiments")
        return
      }

      // Fetch associated campaign if exists
      let campaign = null
      if (experimentData.campaign_id) {
        const { data: campaignData, error: campaignError } = await supabase
          .from("campaigns")
          .select("id, title, description")
          .eq("id", experimentData.campaign_id)
          .single()
          
        if (!campaignError && campaignData) {
          campaign = campaignData
        }
      }

      // Transform data to match interface
      const transformedData: Experiment = {
        ...experimentData,
        campaign,
        segments: experimentData.experiment_segments.map((es: any) => ({
          id: es.segment.id,
          name: es.segment.name,
          participants: es.participants || 0
        }))
      }

      setExperiment(transformedData)
      
      // Set editor content
      if (editor && transformedData.instructions) {
        const formattedHTML = markdownToHTML(transformedData.instructions)
        editor.commands.setContent(formattedHTML)
      }
    } catch (error) {
      console.error("Error:", error)
      toast.error("An unexpected error occurred")
      router.push("/experiments")
    } finally {
      setIsLoading(false)
    }
  }

  const handleToggleEdit = () => {
    console.log("Toggle edit mode - but editor is always editable")
  }

  const handleSaveChanges = async () => {
    if (!experiment || !currentSite) return
    
    setIsSaving(true)
    try {
      console.log("Saving experiment changes...");

      // Convert HTML content back to markdown for storage
      const markdownInstructions = htmlToMarkdown(editor?.getHTML() || '')

      // Get preview URL from the experiment state
      const preview_url = experiment.preview_url

      // Update experiment in Supabase
      const supabase = createClient()
      const { error } = await supabase
        .from('experiments')
        .update({
          instructions: markdownInstructions,
          name: editForm.name,
          description: editForm.description,
          hypothesis: editForm.hypothesis,
          validations: editForm.validations,
          preview_url
        })
        .eq('id', experiment.id)
        .eq('site_id', currentSite.id)

      if (error) {
        throw new Error(error.message)
      }

      // Process segment changes if any using optimized function
      if (pendingSegmentChanges) {
        const segmentResult = await handleExperimentSegmentChanges(experiment, pendingSegmentChanges);
        
        if (!segmentResult.success) {
          throw new Error(segmentResult.error || "Failed to update segments");
        }
        
        // Reset segment changes
        setPendingSegmentChanges(null);
      }

      // Update local state
      setExperiment(prev => 
        prev ? { 
          ...prev, 
          instructions: markdownInstructions,
          name: editForm.name,
          description: editForm.description,
          hypothesis: editForm.hypothesis,
          validations: editForm.validations,
          preview_url
        } : null
      )
      
      // Update document title and breadcrumb
      document.title = `${editForm.name} | Experiments`
      const event = new CustomEvent('breadcrumb:update', {
        detail: {
          title: editForm.name,
          path: `/experiments/${experiment.id}`,
          section: 'experiments'
        }
      })
      window.dispatchEvent(event)
      
      // Reset unsaved changes
      setUnsavedChanges(false)
      
      // Dispatch event to notify the experiment was saved successfully
      window.dispatchEvent(new CustomEvent('experiment:saved'));
      
      // Refresh experiment data
      await loadExperiment();
      
      toast.success("Experiment updated successfully")
    } catch (error) {
      console.error("Error updating experiment:", error)
      toast.error("Failed to update experiment")
    } finally {
      setIsSaving(false)
    }
  }

  const handleStartExperiment = async (experimentId: string) => {
    try {
      setIsActionLoading(true)
      const result = await startExperiment(experimentId)
      
      if (result.error) {
        toast.error(result.error)
        return
      }

      // Update local state
      setExperiment(prev => 
        prev ? { 
          ...prev, 
          status: "active", 
          start_date: new Date().toISOString() 
        } : null
      )

      toast.success("Experiment started successfully")
    } catch (error) {
      toast.error("An unexpected error occurred")
    } finally {
      setIsActionLoading(false)
    }
  }

  const handleStopExperiment = async (experimentId: string) => {
    try {
      setIsActionLoading(true)
      const result = await stopExperiment(experimentId)
      
      if (result.error) {
        toast.error(result.error)
        return
      }

      // Update local state
      setExperiment(prev => 
        prev ? { 
          ...prev, 
          status: "completed", 
          end_date: new Date().toISOString() 
        } : null
      )

      toast.success("Experiment stopped successfully")
    } catch (error) {
      toast.error("An unexpected error occurred")
    } finally {
      setIsActionLoading(false)
    }
  }

  const handleStatusChange = async (newStatus: "draft" | "active" | "completed") => {
    if (!experiment) return;
    
    // If current status is the same as new status, do nothing
    if (experiment.status === newStatus) return;
    
    setIsActionLoading(true);
    try {
      let result;
      
      // Use existing specialized functions for active and completed
      if (newStatus === "active") {
        result = await startExperiment(experiment.id);
      } else if (newStatus === "completed") {
        result = await stopExperiment(experiment.id);
      } else {
        // For draft status, use the new generic function
        result = await setExperimentStatus(experiment.id, newStatus);
      }
      
      if (result.error) {
        toast.error(result.error);
        return;
      }

      // Update local state
      setExperiment(prev => 
        prev ? { 
          ...prev, 
          status: newStatus,
          // Update dates accordingly
          start_date: newStatus === "active" ? new Date().toISOString() : prev.start_date,
          end_date: newStatus === "completed" ? new Date().toISOString() : prev.end_date
        } : null
      );

      toast.success(`Experiment ${newStatus === "draft" ? "set to draft" : newStatus === "active" ? "started" : "completed"} successfully`);
    } catch (error) {
      toast.error("An unexpected error occurred while updating experiment status");
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteExperiment = async () => {
    if (!experiment || !currentSite) return
    
    try {
      // Delete experiment from Supabase
      const supabase = createClient()
      const { error } = await supabase
        .from('experiments')
        .delete()
        .eq('id', experiment.id)
        .eq('site_id', currentSite.id)

      if (error) {
        throw new Error(error.message)
      }
      
      toast.success("Experiment deleted successfully")
      router.push('/experiments')
    } catch (error) {
      console.error("Error deleting experiment:", error)
      toast.error("Failed to delete experiment")
    }
  }

  if (isLoading || !experiment) {
    return <ExperimentSkeleton />
  }

  return <ExperimentDetailView editor={editor} experiment={experiment} isSaving={isSaving}
    isActionLoading={isActionLoading} onSave={handleSaveChanges} onStart={handleStartExperiment}
    onStop={handleStopExperiment} onToggleEdit={handleToggleEdit} onDelete={handleDeleteExperiment}
    hasUnsavedChanges={unsavedChanges} onStatusChange={handleStatusChange} editForm={editForm}
    onFormChange={(field, value) => {
      setEditForm(prev => ({ ...prev, [field]: value }))
      setUnsavedChanges(true)
    }} />
}
