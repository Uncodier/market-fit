import type { ReactNode } from 'react'
import { ChevronRight, type LucideIcon } from '@/app/components/ui/icons'
import css from './canvas-inspector.module.css'

export function InspectorSection({ title, icon: Icon, children, defaultOpen = true }: {
  title: string; icon: LucideIcon; children: ReactNode; defaultOpen?: boolean
}) {
  return <section aria-label={title} className={css.section}>
    <details open={defaultOpen}>
      <summary className={css.caption}>
        <ChevronRight size={12} strokeWidth={1.5} className={css.chevron} />
        <span className={css.sectionIcon}><Icon size={14} strokeWidth={1.5} /></span>
        <span className={css.sectionName}>{title}</span>
      </summary>
      <div className={css.sectionBody}>{children}</div>
    </details>
  </section>
}