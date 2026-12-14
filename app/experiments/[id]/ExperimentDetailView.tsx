import type { ComponentProps } from "react"
import { EditorContent } from "@tiptap/react"
import { ScrollArea } from "@/app/components/ui/scroll-area"
import { ExperimentStatusBar } from "../components/ExperimentStatusBar"
import { ExperimentDetails, MenuBar } from "./components"

type DetailProps = Pick<ComponentProps<typeof MenuBar>,
  "editor" | "experiment" | "isSaving" | "onSave" | "onStart" | "onStop" | "onToggleEdit" | "onDelete" | "hasUnsavedChanges"
> & Pick<ComponentProps<typeof ExperimentDetails>, "editForm" | "onFormChange"> & {
  isActionLoading: boolean
  onStatusChange: ComponentProps<typeof ExperimentStatusBar>["onStatusChange"]
}

export function ExperimentDetailView({ editor, experiment, isSaving, isActionLoading, onSave, onStart, onStop,
  onToggleEdit, onDelete, hasUnsavedChanges, onStatusChange, editForm, onFormChange }: DetailProps) {
  return (
    <div className="flex h-[calc(100vh-var(--topbar-height,64px))]">
      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-none">
          <MenuBar
            editor={editor}
            experiment={experiment}
            onSave={onSave}
            isSaving={isSaving}
            isEditing={true}
            isLoading={isActionLoading}
            onStart={onStart}
            onStop={onStop}
            onToggleEdit={onToggleEdit}
            onDelete={onDelete}
            hasUnsavedChanges={hasUnsavedChanges}
          />
        </div>
        <div className="flex-1 overflow-auto">
          <EditorContent
            editor={editor}
            className="h-full"
          />
        </div>
      </div>

      {/* Experiment Details Panel */}
      <div className="w-80 border-l bg-muted/30 flex flex-col h-full">
        <div className="flex flex-col h-full">
          {/* Panel Header */}
          <div className="h-[var(--workspace-header-height)] border-b flex items-center justify-center px-4">
            {experiment && (
              <ExperimentStatusBar
                currentStatus={experiment.status}
                onStatusChange={(newStatus) => {
                  onStatusChange(newStatus);
                }}
              />
            )}
          </div>

          {/* Panel Content */}
          <div className="flex-1 overflow-hidden p-0">
            <ScrollArea className="h-full">
              <div className="p-4 space-y-6">
                <ExperimentDetails
                  experiment={experiment}
                  editForm={editForm}
                  onFormChange={onFormChange}
                />
              </div>
            </ScrollArea>
          </div>
        </div>
      </div>
    </div>
  )
}
