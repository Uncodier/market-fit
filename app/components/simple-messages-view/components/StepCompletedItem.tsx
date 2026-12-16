import React from 'react'
import { CheckCircle } from "@/app/components/ui/icons"
import { InstanceLog } from '../types'

interface StepCompletedItemProps {
  log: InstanceLog
  isDarkMode: boolean
}

export const StepCompletedItem: React.FC<StepCompletedItemProps> = ({
  log,
  isDarkMode
}) => {
  // Some persisted executions have only the arguments; older writers used a KV message.
  const args = log.tool_args
  const stepNumber = (log.message || '').match(/step=(\d+)/)?.[1] ??
    (args && (typeof args.step === 'number' || typeof args.step === 'string') && /^\d+$/.test(String(args.step)) ? args.step : null)
  const assistantMessage = (log.message || '').match(/assistant_message=(.+)/)?.[1] ??
    (typeof args?.assistant_message === 'string' ? args.assistant_message : null)

  return (
    <div className="w-full min-w-[min(100%,450px)] overflow-hidden max-w-[calc(100%-80px)] lg:max-w-3xl mx-auto">
      <div 
        className="rounded-lg p-4 text-sm"
        style={{ 
          backgroundColor: isDarkMode ? '#2d2d3d' : '#f0f0f5',
          borderLeft: '3px solid #10b981', // Green accent for completed steps
          borderTop: 'none',
          borderRight: 'none',
          borderBottom: 'none',
          boxShadow: 'none', 
          outline: 'none',
          filter: 'none'
        }}
      >
        <div className="flex items-center gap-2 mb-2">
          <CheckCircle className="h-4 w-4 text-green-500 flex-shrink-0" />
          <span className="text-sm font-medium text-green-600 dark:text-green-500">
            Step {stepNumber} completed
          </span>
        </div>
        
        {assistantMessage && (
          <div className="text-sm text-muted-foreground leading-relaxed">
            {assistantMessage}
          </div>
        )}
        
        <div className="text-xs text-muted-foreground mt-2 opacity-70">
          {new Date(log.created_at).toLocaleTimeString([], { 
            hour: "2-digit", 
            minute: "2-digit" 
          })}
        </div>
      </div>
    </div>
  )
}
