"use client"

import { useContext } from 'react'
import { WorkspaceAssistantContext } from '../screen-assistant/workspace-assistant-context'
import { openScreenAssistant } from '../screen-assistant/help-event'
import { HelpCircle } from "@/app/components/ui/icons"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip"
import { Button } from "./button"
import { cn } from "@/lib/utils"

export function HelpButton({ className, size = 'md', tooltipText = 'Open help' }: {
  className?: string; size?: 'sm' | 'md' | 'lg'; tooltipText?: string
}) {
  const assistant = useContext(WorkspaceAssistantContext)

  const sizeClasses = {
    sm: "h-8 w-8 !min-w-0 !p-0 aspect-square",
    md: "h-9 w-9 !min-w-0 !p-0 aspect-square", 
    lg: "h-10 w-10 !min-w-0 !p-0 aspect-square"
  }

  const iconSizes = {
    sm: "h-4 w-4",
    md: "h-5 w-5",
    lg: "h-6 w-6"
  }

  if (!assistant) return null

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            className={cn(sizeClasses[size], "transition-colors duration-200 rounded-full flex items-center justify-center shrink-0", className)}
            type="button" data-assistant-help
            onClick={e => { if (!openScreenAssistant(e.currentTarget)) assistant.openGeneral() }}
          >
            <HelpCircle className={iconSizes[size]} />
            <span className="sr-only">Help</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center">
          <p className="text-sm">{tooltipText === 'Open assistant' || tooltipText.startsWith('layout.') ? 'Open help' : tooltipText}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}