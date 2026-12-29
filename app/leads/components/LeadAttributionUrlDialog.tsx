"use client"

import { useContext, useEffect, useId, useRef, useState } from "react"
import useSWR from "swr"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Copy } from "@/app/components/ui/icons"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { NativeSelect } from "@/app/components/ui/native-select"
import { Textarea } from "@/app/components/ui/textarea"
import type { Site } from "@/app/context/site-types"
import { useAuth } from "@/app/hooks/use-auth"
import { siteMembersService } from "@/app/services/site-members-service"
import { copyToClipboard } from "@/app/utils/clipboard"
import { attributionDefaults, attributionOrigin, buildLeadAttributionUrl, contents, mediums, sources, suggestedMedium, type AttributionLead, type AttributionParams } from "../attribution-url"
import { issueLeadAttributionLink } from "../attribution-actions"
import { LeadAttributionOptions } from "./LeadAttributionOptions"

type Props = {
  site: Pick<Site, "id" | "url" | "resource_urls">
  lead: AttributionLead
  onClose: () => void
  onCloseAutoFocus: (event: Event) => void
}

export function LeadAttributionUrlDialog({ site, lead, onClose, onCloseAutoFocus }: Props) {
  const { user, isLoading } = useAuth()
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent size="lg" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogHeader>
        <DialogTitle>Generate attribution URL</DialogTitle>
        <DialogDescription>Personalize a link for {lead.name}. Changes here won’t update the lead.</DialogDescription>
      </DialogHeader>
      {user && !isLoading ? <AttributionFields key={user.id} userId={user.id} site={site} lead={lead} onClose={onClose} /> :
        <DialogBody>{isLoading ? "Loading your account…" : "Sign in to generate an attribution URL."}</DialogBody>}
    </DialogContent>
  </Dialog>
}

type Option = { id: string; name: string }

function Choice({ label, value, options, onChange, optional = false }: {
  label: string; value: string; options: (Option | string)[]; onChange: (value: string) => void; optional?: boolean
}) {
  const id = useId()
  return <div className="min-w-0 space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <NativeSelect className="border-input bg-background text-foreground" id={id} value={value} onChange={event => onChange(event.target.value)}>
      {optional && <option value="">Not included</option>}
      {options.map(option => typeof option === "string"
        ? <option key={option} value={option}>{option.replaceAll("_", " ")}</option>
        : <option key={option.id} value={option.id}>{option.name}</option>)}
    </NativeSelect>
  </div>
}

// Keep the lead's saved relation selected while the page is still loading its labels.
function withSavedOption(options: Option[], id: string | null | undefined) {
  return id && !options.some(option => option.id === id) ? [{ id, name: `Current (${id})` }, ...options] : options
}

function useLinkReference(siteId: string, origin: string | null, params: AttributionParams) {
  const [attempt, retry] = useState(0)
  const [issued, setIssued] = useState<{
    params: AttributionParams; origin: string; attempt: number; reference?: string; error?: string
  }>()
  useEffect(() => {
    if (!origin) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const result = await issueLeadAttributionLink({ ...params, siteId, origin })
        .catch(() => ({ error: "Could not generate a link." }))
      if (!cancelled) setIssued({ params, origin, attempt, ...result })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [siteId, origin, params, attempt])
  const current = issued?.params === params && issued.origin === origin && issued.attempt === attempt ? issued : undefined
  return { ...current, retry: () => retry(value => value + 1) }
}

function AttributionFields({ site, lead, userId, onClose }: Omit<Props, "onCloseAutoFocus"> & { userId: string }) {
  const id = useId()
  const preview = useRef<HTMLTextAreaElement>(null)
  const { segments, campaigns } = useContext(LeadAttributionOptions)
  const { data: members = [], error } = useSWR(["lead-attribution-members", site.id, userId],
    () => siteMembersService.getAssigneeOptions(site.id), { revalidateOnFocus: false, shouldRetryOnError: false })
  const [params, setParams] = useState(() => attributionDefaults(lead, userId))
  const [destinationKey, setDestinationKey] = useState<string>()
  const [customUrl, setCustomUrl] = useState("")
  const segmentUrl = segments.find(segment => segment.id === params.segment_id)?.url
  const destinations = [
    { id: "site", name: "Site URL", url: site.url },
    { id: "segment", name: "Segment URL", url: segmentUrl },
    ...(site.resource_urls ?? []).map(({ key, url }, index) => ({ id: `resource-${index}`, name: key, url })),
  ].filter(item => item.url && item.name)
  const selected = destinationKey === undefined
    ? destinations.find(item => item.id === "site" || item.id === "segment")
    : destinations.find(item => item.id === destinationKey)
  const destination = selected?.url ?? customUrl
  const origin = attributionOrigin(destination)
  const link = useLinkReference(site.id, origin, params)
  const href = link.reference ? buildLeadAttributionUrl(destination, params, link.reference) : null
  const set = (field: keyof typeof params) => (value: string) => setParams(previous => ({ ...previous, [field]: value }))
  const users = [{ id: userId, name: "You" }, ...members.filter(member => member.id !== userId).map(member => ({
    ...member, name: member.id === lead.assignee_id ? `${member.name} (assignee)` : member.name,
  }))]
  const campaignOptions = campaigns.filter(c => c.siteId === site.id).map(c => ({ id: c.id, name: c.title }))

  async function copy() {
    if (!href) return
    if (await copyToClipboard(href)) toast.success("Attribution URL copied")
    else {
      preview.current?.focus()
      preview.current?.select()
      toast.error("Copy the selected URL manually.")
    }
  }

  return <>
    <DialogBody className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Choice label="Destination" options={[...destinations, { id: "custom", name: "Custom URL" }]}
          value={selected?.id ?? "custom"} onChange={setDestinationKey} />
        <div className="min-w-0 space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${id}-destination`}>Destination URL</Label>
          <Input type="url" id={`${id}-destination`} value={destination} placeholder="https://example.com/landing"
            onChange={event => { setDestinationKey("custom"); setCustomUrl(event.target.value) }} aria-invalid={!origin} />
          {!origin && <p role="alert" className="text-sm text-destructive">Enter an HTTP or HTTPS URL without embedded credentials.</p>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice label="Attributed to" options={users} value={params.user_id} onChange={set("user_id")} optional />
        <Choice label="Segment" options={withSavedOption(segments, lead.segment_id)} value={params.segment_id} onChange={set("segment_id")} optional />
        <Choice label="Campaign" options={withSavedOption(campaignOptions, lead.campaign_id)} value={params.utm_campaign} onChange={set("utm_campaign")} optional />
        <Choice label="Source" options={sources} value={params.utm_source} onChange={source => setParams(previous => ({
          ...previous, utm_source: source, utm_medium: suggestedMedium(source, lead),
        }))} />
        <Choice label="Medium" options={mediums} value={params.utm_medium} onChange={set("utm_medium")} />
        <Choice label="Content" options={contents} value={params.utm_content} onChange={set("utm_content")} optional />
      </div>
      {error && <p role="status" className="text-sm text-muted-foreground">Other team members could not be loaded.</p>}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-term`}>Search term (optional)</Label>
        <Input id={`${id}-term`} maxLength={512} value={params.utm_term} onChange={event => set("utm_term")(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-preview`}>Attribution URL</Label>
        <Textarea ref={preview} id={`${id}-preview`} readOnly rows={4} value={href ?? ""} onFocus={event => event.target.select()}
          className="resize-none bg-muted/40 font-mono text-xs md:text-xs" />
        {link.error ? <p role="alert" className="text-sm text-destructive">{link.error} <Button variant="link" onClick={link.retry}>Retry</Button></p>
          : origin && !href ? <p role="status" className="text-sm">Generating link…</p>
          : <p className="text-xs text-muted-foreground">Valid for 90 days. A tracked visit records a completed Website Visit for this lead, even if the link is forwarded. The destination must use this site’s tracker.</p>}
      </div>
    </DialogBody>
    <DialogFooter>
      <Button variant="outline" onClick={onClose}>Done</Button>
      <Button type="button" disabled={!href} onClick={copy}><Copy className="mr-2 h-4 w-4" />Copy URL</Button>
    </DialogFooter>
  </>
}