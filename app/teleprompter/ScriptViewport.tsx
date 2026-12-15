import type { Ref } from "react"
import type { TeleprompterSettings } from "./SettingsPanel"

export function ScriptViewport({ scrollContainerRef, scriptRef, settings, text, viewportHalf = '50dvh' }: {
  scrollContainerRef: Ref<HTMLDivElement>
  scriptRef?: Ref<HTMLDivElement>
  settings: TeleprompterSettings
  text: string
  viewportHalf?: string
}) {
  // At either scroll limit the center of the corresponding line is at eye level.
  const spacer = `max(0px, calc(${viewportHalf} - ${settings.fontSize * settings.lineHeight / 2}px))`
  return (
    <div ref={scrollContainerRef} aria-label="Script" role="region" style={{
      height: '100%', boxSizing: 'border-box', overflowY: 'auto', scrollbarWidth: 'none',
      overflowAnchor: 'none', scrollBehavior: 'auto', paddingBlock: spacer, paddingInline: settings.padding,
    }}>
      <div ref={scriptRef} style={{
        fontSize: settings.fontSize, lineHeight: settings.lineHeight, color: settings.textColor,
        fontFamily: 'Inter, system-ui, sans-serif', textAlign: 'center', maxWidth: 800, margin: '0 auto',
        whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
      }}>
        {text || 'No content available for teleprompter.'}
      </div>
    </div>
  )
}