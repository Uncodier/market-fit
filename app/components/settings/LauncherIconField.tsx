"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { useController, useFormContext } from "react-hook-form"
import { useSite } from "@/app/context/SiteContext"
import { useCreditPeriodActive } from "@/app/hooks/use-credit-period-active"
import { Button } from "../ui/button"
import { SectionCardTitle } from "../ui/section-card"
import { Loader2, Pencil, RotateCcw, UploadCloud } from "../ui/icons"
import { MakinariIsotype } from "../ui/makinari-isotype"
import { canBrandLauncher, launcherInk, readLauncherMask } from "./launcher-mask"
import type { SiteFormValues } from "./form-schema"

function Preview({ mask, color }: { mask: string; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ink = launcherInk(color)
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d")
    if (!ctx) return
    const bytes = atob(mask.slice(3))
    const frame = ctx.createImageData(64, 64)
    for (let i = 0; i < 4096; i++) {
      const byte = bytes.charCodeAt(i >> 1)
      frame.data.fill(ink, i * 4, i * 4 + 3)
      frame.data[i * 4 + 3] = (i % 2 ? byte & 15 : byte >> 4) * 17
    }
    ctx.putImageData(frame, 0, 0)
  }, [ink, mask])
  return <span className="grid size-16 shrink-0 place-items-center rounded-full shadow-sm ring-1 ring-inset ring-black/5 sm:size-20" style={{ backgroundColor: color }}>
    {mask ? <canvas ref={canvas} width={64} height={64} className="size-9" aria-label="Custom icon preview" />
      : <MakinariIsotype height={36} className={ink ? "brightness-100 dark:brightness-100" : "brightness-0 dark:brightness-0"} />}
  </span>
}

export function LauncherIconField({ siteId, saving, onBusy }: {
  siteId?: string; saving: boolean; onBusy: (busy: boolean) => void
}) {
  const { currentSite } = useSite()
  useCreditPeriodActive(currentSite?.billing?.plan_credit_period_start, currentSite?.billing?.direct_license_period_end)
  const allowed = currentSite?.id === siteId && canBrandLauncher(currentSite)
  const planAvailable = !!currentSite && currentSite.id === siteId && currentSite.billing_read_status !== "unavailable"
  const { control, watch } = useFormContext<SiteFormValues>()
  const { field } = useController({ control, name: "tracking.chat_launcher_mask", defaultValue: "" })
  const accent = watch("tracking.chat_accent_color") || "#e0ff17"
  const mask = allowed && /^v1:[A-Za-z0-9+/]{2731}=$/.test(field.value || "") ? field.value! : ""
  const [error, setError] = useState("")
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const hintId = useId()
  const pending = useRef(0)
  useEffect(() => {
    setDragging(false)
    setReading(false)
    setError("")
    return () => { pending.current++; onBusy(false) }
  }, [siteId, allowed, onBusy])

  const disabled = saving || reading
  const preview = <Preview mask={mask} color={/^#[0-9a-f]{6}$/i.test(accent) ? accent : "#2f66c9"} />
  const openPicker = () => input.current?.click()

  async function select(file: File) {
    if (!allowed || disabled) return
    const id = ++pending.current
    setReading(true)
    onBusy(true)
    setError("")
    try {
      const next = await readLauncherMask(file)
      if (id === pending.current) field.onChange(next)
    } catch (reason) {
      if (id === pending.current) setError(reason instanceof Error ? reason.message : "Could not read this icon.")
    } finally {
      if (id === pending.current) {
        setReading(false)
        onBusy(false)
      }
    }
  }

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-5 gap-y-4 rounded-lg ${dragging ? "bg-accent ring-2 ring-ring" : ""}`}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        event.dataTransfer.dropEffect = allowed && !disabled ? "copy" : "none"
        setDragging(allowed && !disabled)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
      }}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        if (!allowed || disabled) return
        const files = event.dataTransfer.files
        if (files.length !== 1) return setError("Drop one PNG or SVG at a time.")
        void select(files[0])
      }}>
      <div className="flex min-w-0 flex-[1_1_19rem] items-center gap-4 sm:gap-5">
        {allowed ? (
          <Button type="button" variant="ghost" size="icon"
            className="group relative h-16 w-16 cursor-pointer hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:h-20 sm:w-20"
            aria-label="Choose chat icon" aria-describedby={hintId} disabled={disabled} onClick={openPicker}>
            {preview}
            <span className="absolute bottom-0 right-0 grid size-6 place-items-center rounded-full border bg-background text-foreground shadow-sm transition-colors group-hover:bg-accent sm:size-7">
              <Pencil size={13} aria-hidden />
            </span>
          </Button>
        ) : preview}
        <div className="min-w-0 space-y-1">
          <SectionCardTitle>Website Channel</SectionCardTitle>
          <p id={hintId} className="text-sm leading-5 text-muted-foreground">
            {allowed ? "Upload or drop a transparent PNG or SVG up to 512 KiB. The icon adapts to black or white."
              : planAvailable ? "Custom chat icons are available on paid plans." : "Chat icon settings are currently unavailable."}
          </p>
        </div>
      </div>
      {allowed ? (
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <input hidden ref={input} type="file" accept="image/png,image/svg+xml,.png,.svg"
            aria-label="Chat icon file" disabled={disabled} onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void select(file)
            }} />
          <Button type="button" variant="outline" size="sm" className="gap-2" disabled={disabled}
            aria-describedby={hintId} onClick={openPicker}>
            {reading ? <Loader2 size={16} className="motion-reduce:animate-none" aria-hidden /> : <UploadCloud size={16} aria-hidden />}
            {reading ? "Preparing icon…" : mask ? "Replace icon" : "Upload icon"}
          </Button>
          {mask && (
            <Button type="button" variant="ghost" size="sm" className="gap-2 text-muted-foreground" disabled={disabled}
              onClick={() => { setError(""); field.onChange("") }}>
              <RotateCcw size={14} aria-hidden /> Restore Makinari
            </Button>
          )}
        </div>
      ) : planAvailable && (
        <Button asChild variant="outline" size="sm">
          <Link href="/billing" aria-describedby={hintId}>Upgrade plan</Link>
        </Button>
      )}
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </div>
  )
}