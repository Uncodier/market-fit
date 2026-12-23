"use client"

import { useFormContext, useWatch } from "react-hook-form"
import { useState } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { type SiteFormValues } from "./form-schema"
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "../ui/form"
import { Input } from "../ui/input"
import { Switch } from "../ui/switch"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardContent,
  SectionCardFooter,
} from "@/app/components/ui/section-card"
import { Button } from "../ui/button"
import { Copy, Check, ChevronDown, ChevronUp } from "../ui/icons"
import { Textarea } from "../ui/textarea"
import { ColorInput } from "../ui/color-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import { toast } from "sonner"
import { SupportChannelsSection } from "./SupportChannelsSection"
import { SettingsChannelAgentAssignmentsProvider } from "./channel-agent-assignments-provider"
import { ChannelAgentRow, ChannelHeaderActions } from "./channel-agent-row"
import { createTrackingSnippet } from "./tracking-snippet"
import { LauncherIconField } from "./LauncherIconField"

export interface ChannelsSectionProps {
  active: boolean
  siteId?: string
  siteName?: string
  onSave?: (data: SiteFormValues) => boolean | void | Promise<boolean | void>
  copyTrackingCode?: () => void
  codeCopied?: boolean
  excludeWebsite?: boolean
}

const WEBSITE_TRACKING_FIELDS = [
  "tracking.track_visitors",
  "tracking.track_actions",
  "tracking.record_screen",
  "tracking.show_cookie_consent",
  "tracking.enable_chat",
  "tracking.chat_accent_color",
  "tracking.chat_launcher_mask",
  "tracking.allow_anonymous_messages",
  "tracking.chat_position",
  "tracking.chat_title",
  "tracking.welcome_message",
  "tracking.analytics_provider",
  "tracking.analytics_id",
  "tracking.tracking_code",
] as const

export function ChannelsSection({ 
  active, 
  siteId, 
  siteName, 
  onSave, 
  copyTrackingCode, 
  codeCopied,
  excludeWebsite = false
}: ChannelsSectionProps) {
  const form = useFormContext<SiteFormValues>()
  const { t } = useLocalization()
  const tracking = useWatch({ control: form.control, name: "tracking" })
  const enableChat = tracking?.enable_chat
  const defaults = form.formState.defaultValues?.tracking
  const hasWebsiteChanges = WEBSITE_TRACKING_FIELDS.some(path => {
    const key = path.slice("tracking.".length) as keyof SiteFormValues["tracking"]
    return (tracking?.[key] ?? "") !== (defaults?.[key] ?? "")
  })
  const [showTrackingCode, setShowTrackingCode] = useState(false)
  const [savingCard, setSavingCard] = useState<string | null>(null)
  const [readingIcon, setReadingIcon] = useState(false)

  const handleSave = async (cardId: string) => {
    if (!onSave || !hasWebsiteChanges || savingCard || readingIcon) return
    setSavingCard(cardId)
    try {
      const submitted = form.getValues(WEBSITE_TRACKING_FIELDS)
      const values = { ...form.getValues(), tracking: { ...form.getValues("tracking") } }
      const saved = await onSave(values)
      if (saved === false) return

      WEBSITE_TRACKING_FIELDS.forEach((field, index) => {
        const latest = form.getValues(field)
        if (submitted[index] === undefined) return
        form.resetField(field, { defaultValue: submitted[index] })
        if (latest !== submitted[index]) form.setValue(field, latest, { shouldDirty: true })
      })
    } finally {
      setSavingCard(null)
    }
  }

  const handleCopyTrackingCode = async () => {
    if (copyTrackingCode) {
      return copyTrackingCode()
    }
    
    const trackingCode = createTrackingSnippet(
      siteId || siteName || "YOUR_SITE_ID",
    )

    try {
      // Try to use the modern Clipboard API first
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(trackingCode)
        toast.success("Tracking code copied to clipboard")
        return
      }
      
      // Fallback to older document.execCommand method
      const textArea = document.createElement('textarea')
      textArea.value = trackingCode
      
      // Make the textarea out of viewport
      textArea.style.position = 'fixed'
      textArea.style.left = '-999999px'
      textArea.style.top = '-999999px'
      document.body.appendChild(textArea)
      
      // Select and copy
      textArea.focus()
      textArea.select()
      
      const success = document.execCommand('copy')
      document.body.removeChild(textArea)
      
      if (success) {
        toast.success("Tracking code copied to clipboard")
      } else {
        throw new Error("Copy command failed")
      }
    } catch (err) {
      console.error("Error copying tracking code:", err)
      toast.error("Failed to copy tracking code. Please try selecting and copying manually.")
    }
  }

  if (!active) return null

  return (
    <SettingsChannelAgentAssignmentsProvider siteId={siteId}>
      <SupportChannelsSection active={active} siteId={siteId} onSave={onSave} />

      {!excludeWebsite && (
      <SectionCard id="website-channel">
        <SectionCardHeader className="flex-row items-start gap-2 py-5 sm:items-center">
          <div className="min-w-0 flex-1">
            <LauncherIconField siteId={siteId} saving={!!savingCard} onBusy={setReadingIcon} />
          </div>
          <ChannelHeaderActions type="website" connectionId="website" label={siteName || "Website"} />
        </SectionCardHeader>
        <SectionCardContent className="space-y-4">
          <FormField
            control={form.control}
            name="tracking.track_visitors"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between">
                <div className="space-y-0.5">
                  <FormLabel>Track Visitors</FormLabel>
                  <FormDescription>
                    Collect anonymous data about visitors to your site
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tracking.track_actions"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between">
                <div className="space-y-0.5">
                  <FormLabel>Track User Actions</FormLabel>
                  <FormDescription>
                    Record clicks, form submissions, and other interactions
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tracking.record_screen"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between">
                <div className="space-y-0.5">
                  <FormLabel>Session Recording</FormLabel>
                  <FormDescription>
                    Record user sessions to replay their experience
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tracking.show_cookie_consent"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between">
                <div className="space-y-0.5">
                  <FormLabel>Show Cookie Consent</FormLabel>
                  <FormDescription>
                    Ask visitors to accept cookies before optional tracking starts
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tracking.enable_chat"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between">
                <div className="space-y-0.5">
                  <FormLabel>Enable Chat</FormLabel>
                  <FormDescription>
                    Show a chat widget on your site for visitor communication
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          
          {enableChat && (
            <FormField
              control={form.control}
              name="tracking.chat_accent_color"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between">
                  <div className="space-y-0.5">
                    <FormLabel>Chat Accent Color</FormLabel>
                    <FormDescription>
                      Customize the color of the chat widget to match your brand
                    </FormDescription>
                  </div>
                  <FormControl>
                    <ColorInput
                      value={field.value}
                      onChange={field.onChange}
                      showHexValue={true}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          )}
          
          {enableChat && (
            <FormField
              control={form.control}
              name="tracking.chat_position"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between">
                  <div className="space-y-0.5">
                    <FormLabel>Chat Position</FormLabel>
                    <FormDescription>
                      Choose where the chat widget appears on your site
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Select
                      value={field.value || "bottom-right"}
                      onValueChange={field.onChange}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="Position" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="bottom-right">Bottom Right</SelectItem>
                        <SelectItem value="bottom-left">Bottom Left</SelectItem>
                        <SelectItem value="top-right">Top Right</SelectItem>
                        <SelectItem value="top-left">Top Left</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormControl>
                </FormItem>
              )}
            />
          )}
          
          {enableChat && (
            <FormField
              control={form.control}
              name="tracking.chat_title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Chat Title</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Chat with us"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Title displayed on the chat widget
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          
          {enableChat && (
            <FormField
              control={form.control}
              name="tracking.welcome_message"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Welcome Message</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Welcome to our website! How can we assist you today?"
                      className="resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Initial message visitors see when the chat widget opens. Default: &quot;Welcome to our website! How can we assist you today?&quot;
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          
          {enableChat && (
            <FormField
              control={form.control}
              name="tracking.allow_anonymous_messages"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between">
                  <div className="space-y-0.5">
                    <FormLabel>Allow Anonymous Messages</FormLabel>
                    <FormDescription>
                      Allow visitors to send messages without providing contact information
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          )}
          
          <div className="mt-8 pt-6 border-t dark:border-white/5 border-black/5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-medium">Chat and Tracking Code</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowTrackingCode(!showTrackingCode)}
                className="h-8 px-2 text-sm"
              >
                {showTrackingCode ? (
                  <>
                    <ChevronUp className="h-4 w-4 mr-1" />
                    Hide Code
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4 mr-1" />
                    Show Code
                  </>
                )}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Add this code to your site to enable tracking and chat functionality
            </p>
            
            {showTrackingCode && (
              <div className="space-y-4">
                <div className="relative">
                  <div className="overflow-x-auto rounded-md border border-border bg-background p-4">
                    <pre className="text-sm text-foreground">
                      <code>
                        {createTrackingSnippet(
                          siteId || siteName || "YOUR_SITE_ID",
                        )}
                      </code>
                    </pre>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="absolute top-4 right-4"
                      onClick={handleCopyTrackingCode}
                    >
                      {codeCopied ? (
                        <>
                          <Check className="h-4 w-4 mr-2" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 mr-2" />
                          Copy
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </SectionCardContent>
        <SectionCardFooter data-channel-footer="website">
          <ChannelAgentRow type="website" connectionId="website" label={siteName || "Website"}>
            <Button type="button" variant="outline" size="sm" data-channel-save="" data-permission="update"
              className="min-w-16 disabled:shadow-none"
              onClick={() => handleSave('website-channel')}
              disabled={!onSave || readingIcon || !!savingCard || !hasWebsiteChanges}>
              {t(savingCard ? "common.saving" : "common.save")}
            </Button>
          </ChannelAgentRow>
        </SectionCardFooter>
      </SectionCard>
      )}
    </SettingsChannelAgentAssignmentsProvider>
  )
}