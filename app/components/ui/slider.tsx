"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"
import { cn } from "@/lib/utils"

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
    thumbLabel?: string; thumbValueText?: string
  }
>(({ className, thumbLabel, thumbValueText, ...props }, ref) => {
  // Check if style-slider-thumb class is applied
  const isStyleSliderThumb = className?.includes('style-slider-thumb')
  const isColorClass = className?.includes('bg-')
  const colorClass = isColorClass ? className : ''
  // Determine if this slider is range (two thumbs)
  const candidate = (props as any).value ?? (props as any).defaultValue
  const isRange = Array.isArray(candidate) && candidate.length > 1
  
  return (
    <SliderPrimitive.Root
      ref={ref}
      className={cn(
        "relative flex w-full touch-none select-none items-center",
        className
      )}
      {...props}
      data-slider-root
    >
      <SliderPrimitive.Track 
        className={cn(
          "relative h-4 w-full grow rounded-full bg-secondary",
          isStyleSliderThumb && "slider-track"
        )}
        data-radix-slider-track
      >
        <SliderPrimitive.Range 
          className={cn(
            "absolute h-full rounded-[inherit]", 
            isStyleSliderThumb ? "slider-range" : (colorClass || "bg-primary")
          )}
          data-radix-slider-range
        />
      </SliderPrimitive.Track>
      {isRange ? (
        <>
          <SliderPrimitive.Thumb 
            className={cn(
              "block h-7 w-7 rounded-full border-3 border-primary bg-background shadow-md hover:scale-110 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", 
              isStyleSliderThumb ? "slider-thumb" : colorClass
            )}
            style={{ borderRadius: '9999px' }}
            data-radix-slider-thumb
          />
          <SliderPrimitive.Thumb 
            className={cn(
              "block h-7 w-7 rounded-full border-3 border-primary bg-background shadow-md hover:scale-110 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", 
              isStyleSliderThumb ? "slider-thumb" : colorClass
            )}
            style={{ borderRadius: '9999px' }}
            data-radix-slider-thumb
          />
        </>
      ) : (
        <SliderPrimitive.Thumb 
          aria-label={thumbLabel}
          aria-valuetext={thumbValueText}
          className={cn(
            "block h-7 w-7 rounded-full border-3 border-primary bg-background shadow-md hover:scale-110 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", 
            isStyleSliderThumb ? "slider-thumb" : colorClass
          )}
          style={{ borderRadius: '9999px' }}
          data-radix-slider-thumb
        />
      )}
    </SliderPrimitive.Root>
  )
})
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider } 