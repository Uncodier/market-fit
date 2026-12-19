'use client';

import type { ReactNode } from "react";
import { Card, CardContent, CardFooter } from "@/app/components/ui/card";
import { Lightbulb } from "./icons"
import { cn } from "@/lib/utils";

interface EmptyCardProps {
  icon?: ReactNode;
  title?: string;
  description?: string;
  actionButton?: ReactNode;
  footer?: ReactNode;
  className?: string;
  contentClassName?: string;
  showShadow?: boolean;
  fill?: boolean;
  variant?: "simple" | "fancy";
  showHint?: boolean;
}

/**
 * EmptyCard component
 * 
 * Use this component to display an empty state within a card.
 * It provides consistent styling for empty states across the application.
 * 
 * Example usage:
 * ```tsx
 * <EmptyCard 
 *   icon={<FileText className="h-10 w-10 text-muted-foreground" />}
 *   title="No documents found"
 *   description="Signed documents appear here so you can review their terms."
 * />
 * ```
 */
export function EmptyCard({
  icon,
  title = "No data available",
  description = "There's no data to display at this time.",
  actionButton,
  footer,
  className,
  contentClassName,
  showShadow = true,
  fill = false,
  variant = "fancy",
  showHint = false
}: EmptyCardProps) {
  const isSimple = variant === "simple"
  
  return (
    <div data-empty-card={variant} className={cn("relative min-w-0", fill && "flex flex-1 flex-col")}>
      <Card className={cn(
        showShadow ? "border-dashed bg-card/50" : "border-0 bg-transparent shadow-none", 
        "w-full relative z-0",
        fill && "flex flex-1 flex-col",
        className
      )}>
        <CardContent className={cn(
          "relative z-[1] flex flex-col items-center justify-center px-6",
          fill ? "min-h-min flex-1 py-6" : "min-h-[300px] pb-0",
          contentClassName
        )}>
          {isSimple ? (
            // Simple version: more subtle styling
            <div data-empty-content className="flex flex-col items-center justify-center space-y-3">
              {icon && (
                <div className="flex justify-center items-center">
                  <div className="w-16 h-16 flex items-center justify-center text-muted-foreground/60">
                    <div className="[&>*]:!w-16 [&>*]:!h-16 [&_svg]:!stroke-current [&_svg]:!fill-current [&_svg_*]:!stroke-current [&_svg_*]:!fill-none flex items-center justify-center">
                      {icon}
                    </div>
                  </div>
                </div>
              )}
              
              {title && (
                <h3 className="text-sm font-medium text-muted-foreground text-center">{title}</h3>
              )}
              
              {description && (
                <p className="text-xs text-muted-foreground/70 leading-relaxed max-w-sm mx-auto text-center">
                  {description}
                </p>
              )}
              
              {actionButton && (
                <div className="pt-1">
                  {actionButton}
                </div>
              )}
            </div>
          ) : (
            // Fancy version: more subtle text styling
            <div data-empty-content className="flex flex-col items-center justify-center space-y-4">
              {/* Hero section with icon */}
              <div className="flex flex-col items-center space-y-3">
                <div className="relative z-[2]">
                  {/* Main icon container - smaller and more subtle */}
                  <div className="w-16 h-16 mx-auto rounded-lg bg-primary/8 backdrop-blur-sm border border-primary/15 flex items-center justify-center shadow-sm">
                    <div className="text-primary/70 flex items-center justify-center [&>*]:!w-6 [&>*]:!h-6 [&_svg]:!stroke-primary/70 [&_svg]:!fill-primary/70 [&_svg_*]:!stroke-primary/70 [&_svg_*]:!fill-none">
                      {icon}
                    </div>
                  </div>
                </div>
                
                {title && (
                  <h3 className="text-sm font-medium text-muted-foreground relative z-[2] text-center">{title}</h3>
                )}
                
                {description && (
                  <p className="text-xs text-muted-foreground/70 leading-relaxed max-w-md mx-auto relative z-[2] text-center">
                    {description}
                  </p>
                )}
              </div>

              {/* Action button */}
              {actionButton && (
                <div className="relative z-[2] pt-1">
                  {actionButton}
                </div>
              )}
              
              {/* Optional automatic operation hint */}
              {showHint && (
                <div className="pt-3 border-t dark:border-white/5 border-black/5/20 relative z-[2]">
                  <p className="text-xs text-muted-foreground/50 max-w-sm mx-auto leading-relaxed text-center">
                    <Lightbulb className="inline-block h-3 w-3 mr-1 mb-0.5" /> <span className="font-medium">Most operations run automatically.</span> Your AI agents work in the background without manual direction. Feel free to return later if you prefer not to actively manage them right now.
                  </p>
                </div>
              )}
            </div>
          )}
        </CardContent>
        {footer && <CardFooter className="justify-end border-t border-border/70 bg-muted/30 px-5 py-3">{footer}</CardFooter>}
      </Card>
    </div>
  );
} 