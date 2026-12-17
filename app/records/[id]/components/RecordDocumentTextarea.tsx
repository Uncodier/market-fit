import type { ComponentProps } from "react"
import { Textarea } from "@/app/components/ui/textarea"
import { cn } from "@/lib/utils"
import styles from "./record-dynamic-form.module.css"

type DocumentTextareaProps = Pick<ComponentProps<typeof Textarea>, "aria-label" | "onChange" | "placeholder"> & {
  value: string
  isTitle?: boolean
}

/** The CSS fallback measures the same controlled value when native field-sizing is unavailable. */
export function RecordDocumentTextarea({ value, placeholder, isTitle, ...props }: DocumentTextareaProps) {
  return (
    <span className={cn(styles.growBox, isTitle ? styles.title : styles.propertyText)}
      data-text={value || placeholder}>
      <Textarea {...props} value={value} placeholder={placeholder} rows={1}
        className="border-0 bg-transparent shadow-none hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:ring-1 focus-visible:ring-primary/30" />
    </span>
  )
}