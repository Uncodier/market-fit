import React from 'react'
import { CheckCircle, ChevronDown, ChevronUp, Pencil, Trash2, Target, X, File, Folder } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { PlanStep, InstancePlan, InstanceAsset } from '../types'
import { ComposerAppendix } from './ComposerAppendix'
import { orphanPlanPause } from '../utils/orphan-plan-pause'

const askActions: Partial<Record<InstancePlan['status'], string>> = {
  pending: 'Start', in_progress: 'Pause', paused: 'Resume',
}

interface StepIndicatorProps {
  steps: PlanStep[]
  instancePlans: InstancePlan[]
  currentStep?: PlanStep | null
  allCompleted: boolean
  allowAskGuidance?: boolean
  expanded: boolean
  onToggleExpanded: () => void
  onCancelPlan?: (planId: string) => void
  onEditPlan?: (plan: InstancePlan) => void
  onEditStep: (step: PlanStep) => void
  onDeleteStep: (stepId: string) => void
  onToggleStepStatus: (stepId: string) => void
  canEditOrDeleteStep: (step: PlanStep) => boolean
  // Assets props
  assets?: InstanceAsset[]
  onDeleteAsset?: (assetId: string) => void
  isBrowserVisible?: boolean
}

export const StepIndicator: React.FC<StepIndicatorProps> = ({
  steps,
  instancePlans,
  currentStep,
  allCompleted,
  allowAskGuidance = false,
  expanded,
  onToggleExpanded,
  onCancelPlan,
  onEditPlan,
  onEditStep,
  onDeleteStep,
  onToggleStepStatus,
  canEditOrDeleteStep,
  assets = [],
  onDeleteAsset,
  isBrowserVisible = false
}) => {
  const displayedPlanId = currentStep?.planId ?? steps[0]?.planId
  const displayedPlan = instancePlans.find(plan => plan.id === displayedPlanId)
  const canEditDisplayedPlan = displayedPlan && ['pending', 'in_progress', 'paused'].includes(displayedPlan.status)
  const canCancelDisplayedPlan = displayedPlan && ['pending', 'in_progress', 'paused', 'blocked'].includes(displayedPlan.status)
  const askAction = displayedPlan && askActions[displayedPlan.status]
  const pause = orphanPlanPause(displayedPlan)
  const meta = displayedPlan?.metadata
  const showAskGuidance = allowAskGuidance && steps.length > 0 && !allCompleted && !meta?.workflow_run && !meta?.workflow_template && !meta?.requirement_id
  // Show widget if there are steps OR assets
  if (steps.length === 0 && assets.length === 0) return null

  return (
    <div
      className="step-indicator-root flex-none w-full shrink-0"
    >
      <div className="mx-auto" style={{ width: '100%', maxWidth: '800px' }}>
        <ComposerAppendix>
          {expanded ? (
            <div className="space-y-2">
              {/* Header with close button */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {assets.length > 0 ? <Folder className="h-4 w-4" /> : <Target className="h-4 w-4" />}
                  <span className="font-medium">
                    {assets.length > 0 ? `Archivos (${assets.length})` : 'Pasos del plan'}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Collapse details"
                  aria-expanded={expanded}
                  onClick={() => onToggleExpanded()}
                  className="h-6 w-6 p-0 hover:bg-muted"
                >
                  <ChevronUp className="h-3 w-3" />
                </Button>
              </div>

              {/* Assets section */}
              {assets.length > 0 && (
                <div className="border-b dark:border-white/5 border-black/5/50 pb-2 mb-2">
                  <div className="flex gap-2 overflow-x-auto pb-2">
                    {assets.map((asset) => {
                      const isImage = asset.file_type.startsWith('image/')
                      return (
                        <div key={asset.id} className="relative group flex-shrink-0">
                          {isImage ? (
                            <img
                              src={asset.file_path}
                              alt={asset.name}
                              className="w-12 h-12 object-cover rounded-lg border dark:border-white/5 border-black/5 cursor-pointer hover:opacity-80 transition-opacity"
                              onClick={() => window.open(asset.file_path, '_blank')}
                            />
                          ) : (
                            <div 
                              className="w-12 h-12 bg-muted rounded-lg border dark:border-white/5 border-black/5 cursor-pointer hover:opacity-80 transition-opacity flex items-center justify-center"
                              onClick={() => window.open(asset.file_path, '_blank')}
                            >
                              <File className="w-6 h-6 text-muted-foreground" />
                            </div>
                          )}
                          {onDeleteAsset && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                onDeleteAsset(asset.id)
                              }}
                              className="absolute top-0.5 right-0.5 w-4 h-4 bg-destructive text-destructive-foreground rounded-full font-inter flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10"
                            >
                              <X className="w-2 h-2" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              
              {/* Current step header - only when plan not completed (when completed, show only assets) */}
              {steps.length > 0 && !allCompleted && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {allCompleted ? (
                    <>
                      <CheckCircle className="h-4 w-4 text-green-500" />
                      <span className="font-medium whitespace-nowrap text-green-600">All steps completed!</span>
                      <span className="text-xs text-green-600/70">Back to step 1</span>
                    </>
                  ) : (
                    <>
                      <span className="font-medium whitespace-nowrap">Paso {currentStep?.order || 1} de {steps.length}</span>
                      <span className="text-xs truncate">- {currentStep?.title}</span>
                    </>
                  )}
                  
                  <div className="flex items-center gap-1 ml-auto">
                    {onEditPlan && canEditDisplayedPlan && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onEditPlan(displayedPlan)}
                        className="h-6 w-6 p-0 hover:bg-muted dark:hover:bg-muted"
                        title="Edit plan"
                        aria-label="Edit plan"
                      >
                        <Pencil className="h-3 w-3 text-muted-foreground" />
                      </Button>
                    )}
                    {onCancelPlan && canCancelDisplayedPlan && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onCancelPlan(displayedPlan.id)
                        }}
                        className="h-6 w-6 p-0 hover:bg-red-100 dark:hover:bg-red-900/30"
                        title="Cancel plan"
                        aria-label="Cancel plan"
                      >
                        <X className="h-3 w-3 text-red-600" />
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* All steps list - hide when plan completed (only assets shown) */}
              {!allCompleted && (
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {steps.map((step, index) => {
                  const canEdit = canEditOrDeleteStep(step)
                  const isCurrentStep = step.id === currentStep?.id
                  const isCompleted = step.status === 'completed'
                  const isInProgress = step.status === 'in_progress'
                  
                  return (
                    <div 
                      key={step.id} 
                      className={`group flex items-center gap-2 p-2 rounded-md transition-colors cursor-pointer ${
                        isCurrentStep ? 'bg-primary/10 border border-primary/20' : 'hover:bg-muted/50'
                      }`}
                      onClick={() => canEdit && onEditStep(step)}
                      title={canEdit ? "Click to edit step" : "Completed step"}
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className={`w-2 h-2 rounded-full font-inter flex-shrink-0 ${
                          isCompleted ? 'bg-green-500' :
                          isInProgress ? 'bg-primary animate-pulse' : 
                          'bg-muted-foreground/60'
                        }`}></div>
                        <span className="text-xs font-medium text-muted-foreground">#{step.order}</span>
                        <span className="text-sm truncate">{step.title}</span>
                      </div>
                      
                      {/* Action buttons - delete only shows on hover */}
                      <div className="flex items-center gap-1">
                        {/* Status Toggle Button */}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            onToggleStepStatus(step.id)
                          }}
                          className={`h-6 w-6 p-0 hover:bg-green-100 dark:hover:bg-green-900/30 transition-opacity ${
                            isCompleted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                          title={isCompleted ? "Mark as pending" : "Mark as completed"}
                        >
                          <CheckCircle className={`h-3 w-3 ${isCompleted ? 'text-green-500' : 'text-muted-foreground'}`} />
                        </Button>

                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              onDeleteStep(step.id)
                            }}
                            className="h-6 w-6 p-0 hover:bg-red-100 dark:hover:bg-red-900/30 opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Delete step"
                          >
                            <Trash2 className="h-3 w-3 text-red-600" />
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
              )}
            </div>
          ) : allCompleted && assets.length > 0 ? (
            /* Collapsed: plan completed – show only assets row */
            <div 
              className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer hover:bg-muted/50 rounded transition-colors"
              onClick={() => onToggleExpanded()}
            >
              <div className="flex items-center -space-x-2">
                {assets.slice(0, 4).map((asset, i) => {
                  const isImage = asset.file_type.startsWith('image/')
                  return (
                    <div key={asset.id} className="w-6 h-6 rounded-full ring-2 ring-background bg-muted flex items-center justify-center overflow-hidden shrink-0" style={{ zIndex: 10 - i }}>
                      {isImage ? (
                        <img src={asset.file_path} alt={asset.name} className="w-full h-full object-cover" />
                      ) : (
                        <File className="w-3 h-3 text-muted-foreground" />
                      )}
                    </div>
                  )
                })}
                {assets.length > 4 && (
                  <div className="w-6 h-6 rounded-full ring-2 ring-background bg-muted text-muted-foreground flex items-center justify-center text-[10px] font-medium shrink-0" style={{ zIndex: 0 }}>
                    +{assets.length - 4}
                  </div>
                )}
              </div>
              <span className="font-medium ml-1">Archivos ({assets.length})</span>
              <span className="text-xs">- Haz clic para ver</span>
              <ChevronDown className="h-3 w-3 ml-auto" />
            </div>
          ) : steps.length > 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              {allCompleted ? (
                <>
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span className="font-medium whitespace-nowrap text-green-600">¡Todos los pasos completados!</span>
                  <span className="text-xs text-green-600/70">Volver al paso 1</span>
                </>
              ) : (
                <>
                  <span className="font-medium whitespace-nowrap">Paso {currentStep?.order || 1} de {steps.length}</span>
                  <span className="text-xs truncate">- {currentStep?.title}</span>
                </>
              )}
              
              <div className="flex items-center gap-1 ml-auto">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Expand details"
                  aria-expanded={expanded}
                  onClick={() => onToggleExpanded()}
                  className="h-6 w-6 p-0 hover:bg-muted"
                >
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ) : (
            <div 
              className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer hover:bg-muted/50 rounded transition-colors"
              onClick={() => onToggleExpanded()}
            >
              {assets.length > 0 ? (
                <>
                  <div className="flex items-center -space-x-2">
                    {assets.slice(0, 4).map((asset, i) => {
                      const isImage = asset.file_type.startsWith('image/')
                      return (
                        <div key={asset.id} className="w-6 h-6 rounded-full ring-2 ring-background bg-muted flex items-center justify-center overflow-hidden shrink-0" style={{ zIndex: 10 - i }}>
                          {isImage ? (
                            <img src={asset.file_path} alt={asset.name} className="w-full h-full object-cover" />
                          ) : (
                            <File className="w-3 h-3 text-muted-foreground" />
                          )}
                        </div>
                      )
                    })}
                    {assets.length > 4 && (
                      <div className="w-6 h-6 rounded-full ring-2 ring-background bg-muted text-muted-foreground flex items-center justify-center text-[10px] font-medium shrink-0" style={{ zIndex: 0 }}>
                        +{assets.length - 4}
                      </div>
                    )}
                  </div>
                  <span className="font-medium ml-1">Archivos ({assets.length})</span>
                  <span className="text-xs">- Haz clic para ver</span>
                  <ChevronDown className="h-3 w-3 ml-auto" />
                </>
              ) : (
                <>
                  <span className="font-medium">No hay plan disponible</span>
                  <span className="text-xs">- El agente generará un plan al comenzar</span>
                </>
              )}
            </div>
          )}
          {pause && <p role="status" className="mt-2 text-xs text-muted-foreground">{pause.message}</p>}
          {showAskGuidance && displayedPlan && askAction && !pause?.needsReview && (
            <p className="mt-2 text-xs text-muted-foreground">
              When this Robot is idle, send a new Ask message:{' '}
              <code className="select-all break-all">{askAction} plan {displayedPlan.id}</code>
            </p>
          )}
        </ComposerAppendix>
      </div>
    </div>
  )
}
