"use client"

import { fetchRead } from "@/lib/http/fetch-read"
import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { BookOpen, UploadCloud } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { Badge } from "@/app/components/ui/badge"
import { SelectorListSkeleton } from "@/app/components/ui/selector-list-skeleton"
import { skillsFromResponse, type ManagedSkill } from "@/app/components/settings/skill-client"

export type SkillSelection = { skill_mode: "auto" | "required"; skill_slugs: string[] }
const MAX_ASSISTANT_SKILL_BYTES = 48_000

function skillBytes(skill: ManagedSkill): number {
  return typeof skill.content === "string" ? new Blob([skill.content]).size : 0
}

export function SkillSelector({ siteId, value, onChange, disabled, menuLabel }: {
  menuLabel?: string
  siteId?: string; value: SkillSelection; onChange: (value: SkillSelection) => void; disabled?: boolean
}) {
  const [catalog, setCatalog] = useState<{ siteId: string; skills: ManagedSkill[]; failed: boolean } | null>(null)
  const current = catalog?.siteId === siteId ? catalog : null
  const skills = current?.skills ?? []
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const id = useId()
  const selectedBytes = skills.filter(skill => value.skill_slugs.includes(skill.slug))
    .reduce((total, skill) => total + skillBytes(skill), 0)

  useEffect(() => {
    setOpen(false)
    if (!siteId) return
    let controller: AbortController | undefined
    const refresh = () => {
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      fetchRead(`/api/skills?site_id=${encodeURIComponent(siteId)}`, { signal, cache: "no-store" })
        .then(response => response.ok ? response.json() : Promise.reject(new Error("Could not load skills")))
        .then(result => { if (!signal.aborted) setCatalog({ siteId, skills: skillsFromResponse(result).filter(skill => skill.enabled !== false), failed: false }) })
        .catch(() => { if (!signal.aborted) setCatalog({ siteId, skills: [], failed: true }) })
    }
    refresh()
    window.addEventListener("focus", refresh)
    window.addEventListener("skill-catalog-updated", refresh)
    return () => {
      controller?.abort()
      window.removeEventListener("focus", refresh)
      window.removeEventListener("skill-catalog-updated", refresh)
    }
  }, [siteId])

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener("pointerdown", dismissOutside)
    document.addEventListener("keydown", dismissOnEscape)
    return () => {
      document.removeEventListener("pointerdown", dismissOutside)
      document.removeEventListener("keydown", dismissOnEscape)
    }
  }, [open])

  return <div ref={rootRef} className="relative">
    <Button
      ref={triggerRef}
      type="button"
      data-composer-tool
      variant="secondary"
      size="sm"
      disabled={disabled || !siteId}
      aria-label="Select skills"
      aria-expanded={open}
      aria-controls={open ? `${id}-options` : undefined}
      title={value.skill_mode === "auto" ? "Skills: Auto" : `Skills: ${value.skill_slugs.length} selected`}
      onClick={() => setOpen(current => !current)}
      className="h-8 px-3 hover:bg-secondary/80 transition-colors duration-200"
    >
      <BookOpen className="h-4 w-4 text-purple-600" />
      <span data-tool-label className="ml-1">{menuLabel ?? 'skills'}</span>
      {value.skill_mode === "required" && value.skill_slugs.length > 0 && (
        <Badge data-tool-count variant="outline" className="ml-1.5 h-5 px-1.5 py-0 text-[10px] flex items-center justify-center">
          {value.skill_slugs.length}
        </Badge>
      )}
    </Button>
    {open && <div id={`${id}-options`} role="group" aria-label="Skill selection options" className={menuLabel ? 'my-1 rounded-md border p-2' : 'absolute bottom-full left-0 z-[100] mb-1 w-64 rounded-md border bg-background p-3 shadow-lg'}>
      <Tabs value={value.skill_mode} onValueChange={mode => {
        if (mode === "auto" || mode === "required") {
          onChange({ skill_mode: mode, skill_slugs: [] })
        }
      }}>
        <TabsList className="grid w-full grid-cols-2" aria-label="Skill mode">
          <TabsTrigger value="auto" disabled={disabled}>Auto</TabsTrigger>
          <TabsTrigger value="required" disabled={disabled}>Selected</TabsTrigger>
        </TabsList>
        <TabsContent value="auto" className="text-xs text-muted-foreground">
          The assistant discovers skills when needed.
        </TabsContent>
        <TabsContent value="required" className="max-h-44 overflow-auto text-sm">
          <input aria-label="Filter skills" className="w-full rounded-md border bg-background p-1 text-sm" value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a skill" />
          {!current ? <SelectorListSkeleton kind="skill" /> : current.failed ? <p role="alert">Could not load skills.</p> : skills.length ? skills.filter(skill => `${skill.name} ${skill.slug}`.toLowerCase().includes(search.toLowerCase())).map(skill => {
            const selected = value.skill_slugs.includes(skill.slug)
            const exceedsBudget = !selected && selectedBytes + skillBytes(skill) > MAX_ASSISTANT_SKILL_BYTES
            return <label key={skill.id} className="flex gap-2 py-1">
              <input type="checkbox" checked={selected} disabled={disabled || (!selected && (value.skill_slugs.length >= 5 || exceedsBudget))}
                onChange={event => onChange({ skill_mode: "required", skill_slugs: event.target.checked ? [...value.skill_slugs, skill.slug] : value.skill_slugs.filter(slug => slug !== skill.slug) })} />{skill.name}
              {exceedsBudget && <span className="text-xs text-muted-foreground">(exceeds 48 KB limit)</span>}
            </label>
          }) : <p className="text-muted-foreground">No site skills available. Add them on the Skills page.</p>}
          <p className="text-xs text-muted-foreground">Select 1–5 skills, up to 48 KB total. Shorten large skills on the Skills page.</p>
          {selectedBytes > MAX_ASSISTANT_SKILL_BYTES && <p role="alert" className="text-xs text-destructive">Selected skills exceed the 48 KB limit. Deselect or shorten a skill.</p>}
        </TabsContent>
      </Tabs>
      <div role="menu" aria-label="Skill actions" className="mt-2 border-t pt-2">
        <Link role="menuitem" href="/skills?tab=manage#skill-editor" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <UploadCloud className="h-4 w-4" />
          Upload new skill
        </Link>
      </div>
    </div>}
  </div>
}