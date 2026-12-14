import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { OptimizedTextarea } from '@/app/components/ui/optimized-textarea'
/** Shared by the workspace composer and its capability-limited screen presentation. */
export const ComposerTextarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<typeof OptimizedTextarea>>(
  function ComposerTextarea(props, ref) {
    return <OptimizedTextarea ref={ref} data-1p-ignore="true" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" {...props} />
  })

export function isComposerSubmitKey(event: React.KeyboardEvent<HTMLTextAreaElement>) {
  return event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing
}
