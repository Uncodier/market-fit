"use client"

import React, { useId, useState } from "react"
import { cn } from "@/lib/utils"

export interface ColorInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  colorPreviewClassName?: string
  containerClassName?: string
  showHexValue?: boolean
}

const ColorInput = React.forwardRef<HTMLInputElement, ColorInputProps>(
  ({ 
    className, 
    colorPreviewClassName, 
    containerClassName, 
    showHexValue = true,
    value, 
    onChange, 
    ...props 
  }, ref) => {
    const [localColor, setLocalColor] = useState("#e0ff17")
    const color = typeof value === "string" && value ? value : localColor
    const generatedId = useId()
    const id = props.id ?? generatedId

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (value === undefined) setLocalColor(e.target.value)
      onChange?.(e)
    }

    return (
      <div className={cn("flex items-center justify-between gap-2", containerClassName)}>
        {showHexValue && (
          <label
            className="text-sm cursor-pointer hover:text-primary transition-colors"
            htmlFor={id}
          >
            {color.toUpperCase()}
          </label>
        )}
        <div
          className={cn(
            "relative h-9 w-9 shrink-0 rounded-md border focus-within:ring-2 focus-within:ring-ring",
            colorPreviewClassName
          )}
          style={{ backgroundColor: color }}
        >
          <input
            {...props}
            id={id}
            type="color"
            className={cn("absolute inset-0 h-full w-full cursor-pointer opacity-0", className)}
            value={color}
            onChange={handleInputChange}
            ref={ref}
          />
        </div>
      </div>
    )
  }
)
ColorInput.displayName = "ColorInput"

export { ColorInput } 