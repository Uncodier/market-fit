import type { ReactNode } from 'react'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import type { ViewMode } from './use-editor-selection'
import styles from './editor-layout.module.css'

const views = [{value:'design',label:'Design'}, {value:'preview',label:'Preview'}, {value:'source',label:'Source'}]
export function isEditorView(value: string): value is ViewMode { return views.some(view=>view.value===value) }

export function EditorViewBar({ children, settings, mode, onChange }: { children: ReactNode; settings: ReactNode; mode: ViewMode; onChange: (value:string)=>void }) {
  return <div className={styles.viewBar} role="group" aria-label="Viewer controls">
    {children}
    <ResponsiveTabsList tabs={views} activeTab={mode} onTabChange={onChange} aria-label="Editor view"
      overflowLabel="More editor views" containerClassName={`${styles.viewTabs} justify-center`} className="h-8 rounded-full p-[0.3rem]" triggerClassName="px-1 py-1 text-xs" />
    <div className={styles.viewSettings}>{settings}</div>
  </div>
}
