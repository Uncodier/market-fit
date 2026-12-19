"use client"

import { Check, ChevronDown, X } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/app/components/ui/dropdown-menu"

export type ProgressiveStatusBarProps<T extends string> = {
  current: T
  forwardPath: readonly T[]
  outcomes?: readonly T[]
  successOutcomes?: readonly T[]
  failureOutcomes?: readonly T[]
  styles: Record<T, string>
  labels: Record<T, string> | ((status: T) => string)
  onChange?: (status: T) => void
  disabled?: boolean
  disabledStatuses?: readonly T[]
  className?: string
}

function labelFor<T extends string>(
  labels: Record<T, string> | ((status: T) => string),
  status: T
) {
  return typeof labels === "function" ? labels(status) : labels[status]
}

export function ProgressiveStatusBar<T extends string>({
  current,
  forwardPath,
  outcomes = [],
  successOutcomes = [],
  failureOutcomes = [],
  styles,
  labels,
  onChange,
  disabled,
  disabledStatuses = [],
  className,
}: ProgressiveStatusBarProps<T>) {
  const currentIndex = forwardPath.indexOf(current)
  const isOutcome = outcomes.includes(current)
  const isSuccessOutcome = successOutcomes.includes(current)

  const isDisabledStatus = (status: T) =>
    Boolean(disabled || (disabledStatuses.includes(status) && current !== status))

  const select = (status: T) => {
    if (isDisabledStatus(status) || status === current) return
    onChange?.(status)
  }

  const segment = (index: number) => {
    const reached = isSuccessOutcome || (!isOutcome && index <= currentIndex)
    return (
      <span
        key={index}
        aria-hidden="true"
        className={cn("block w-full rounded-full transition-colors", reached ? "bg-emerald-500" : "bg-border")}
      />
    )
  }

  return (
    <div className={cn("flex min-w-0 max-w-full items-center gap-3", className)}>
      {/* Desktop view */}
      <div className="hidden md:flex w-full items-center gap-3 overflow-x-auto py-1">
        <div className="grid grid-flow-col auto-cols-fr gap-1.5 shrink-0">
          {forwardPath.map((status, index) => {
            const isCurrent = current === status
            return (
              <button
                key={status}
                type="button"
                disabled={!onChange || isDisabledStatus(status)}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => select(status)}
                className={cn(
                  "flex min-w-16 flex-col items-center gap-1.5 whitespace-nowrap rounded py-1 text-xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&>span]:h-1.5",
                  isCurrent ? "font-semibold text-emerald-700 dark:text-emerald-400" : "font-medium text-muted-foreground",
                  onChange && !isCurrent && "enabled:cursor-pointer enabled:hover:text-foreground enabled:hover:[&>span]:bg-emerald-400",
                  !disabled && !isCurrent && disabledStatuses.includes(status) && "opacity-60"
                )}
              >
                {labelFor(labels, status)}
                {segment(index)}
              </button>
            )
          })}
        </div>
        {outcomes.length > 0 && (
            <div className="flex shrink-0 items-center gap-1.5 border-l pl-3">
              {outcomes.map((status) => {
                const isCurrent = current === status
                const success = successOutcomes.includes(status)
                const failure = failureOutcomes.includes(status)
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={!onChange || isDisabledStatus(status)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      success && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                      failure && "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400",
                      isCurrent && (success ? "bg-emerald-700 text-white dark:text-white" : failure ? "bg-red-700 text-white dark:text-white" : styles[status]),
                      !isCurrent && "enabled:cursor-pointer enabled:hover:shadow-sm enabled:hover:border-current",
                      !disabled && !isCurrent && disabledStatuses.includes(status) && "opacity-60"
                    )}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => select(status)}
                  >
                    {success && <Check aria-hidden={true} className="h-3.5 w-3.5" />}
                    {failure && <X aria-hidden={true} className="h-3.5 w-3.5" />}
                    {labelFor(labels, status)}
                  </button>
                )
              })}
            </div>
        )}
      </div>

      {/* Mobile view */}
      <div className="md:hidden flex min-w-24 flex-col gap-1 text-xs font-semibold">
        {!onChange || disabled ? <span aria-current="step" className="text-center">
          {labelFor(labels, current)}
        </span> : <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex min-h-8 items-center justify-center gap-1">
              {labelFor(labels, current)}
              <ChevronDown className="h-3 w-3 ml-1" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {forwardPath.map((status) => {
              const itemDisabled = isDisabledStatus(status)
              return (
                <DropdownMenuItem
                  key={status}
                  disabled={itemDisabled}
                  className={cn(current === status && "font-bold bg-muted")}
                  onClick={() => select(status)}
                >
                  <div className={cn("w-2 h-2 rounded-full mr-2", styles[status].split(" ").find(c => c.startsWith("bg-")) || "bg-foreground")} />
                  {labelFor(labels, status)}
                </DropdownMenuItem>
              )
            })}
            {outcomes.length > 0 && (
              <>
                <DropdownMenuSeparator />
                {outcomes.map((status) => {
                  const itemDisabled = isDisabledStatus(status)
                  return (
                    <DropdownMenuItem
                      key={status}
                      disabled={itemDisabled}
                      className={cn(current === status && "font-bold bg-muted")}
                      onClick={() => select(status)}
                    >
                      <div className={cn("w-2 h-2 rounded-full mr-2", styles[status].split(" ").find(c => c.startsWith("bg-")) || "bg-foreground")} />
                      {labelFor(labels, status)}
                    </DropdownMenuItem>
                  )
                })}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>}
        <div className="flex h-1 gap-1">{forwardPath.map((_, index) => segment(index))}</div>
      </div>
    </div>
  )
}
