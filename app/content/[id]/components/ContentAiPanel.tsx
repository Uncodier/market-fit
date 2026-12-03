"use client"

import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Card, CardContent } from "@/app/components/ui/card"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/app/components/ui/collapsible"
import { ChevronRight, Loader } from "@/app/components/ui/icons"
import { Label } from "@/app/components/ui/label"
import { ScrollArea } from "@/app/components/ui/scroll-area"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Slider } from "@/app/components/ui/slider"
import { Textarea } from "@/app/components/ui/textarea"
import { cn } from "@/lib/utils"
import type {
  ContentStyle,
  ContentStyleSetter,
} from "../content-item-types"
import { contentStyleLabels } from "../content-item-utils"

const STYLE_CONTROLS = [
  { key: "tone", label: "Tone", low: "🧐", high: "😊" },
  { key: "complexity", label: "Complexity", low: "📝", high: "📚" },
  { key: "creativity", label: "Creativity", low: "📋", high: "🎨" },
  { key: "persuasiveness", label: "Persuasiveness", low: "ℹ️", high: "🔥" },
  { key: "targetAudience", label: "Target Audience", low: "👥", high: "👤" },
  { key: "engagement", label: "Engagement", low: "👔", high: "🤩" },
  { key: "size", label: "Size", low: "📄", high: "📜" },
] as const

const COMPOSER_HEIGHT = "min-h-[120px]"
const SECTION_TRIGGER = "group flex w-full items-center gap-2 rounded-lg p-4 text-sm font-medium transition-colors hover:bg-muted/50"

function AiGenerationSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-6 p-4">
          <div className="space-y-3">
            <div role="status" className="flex items-center gap-2 text-base font-semibold">
              <Loader size={16} className="motion-safe:animate-spin" aria-hidden={true} />
              Generating content…
            </div>
            <div aria-hidden="true" className="grid grid-cols-2 gap-2">
              {["improve", "expand", "style", "summarize"].map((action) => (
                <Skeleton key={action} className="h-10 rounded-full motion-reduce:animate-none" />
              ))}
            </div>
          </div>
          <Card aria-hidden="true" className="border-none bg-muted/30 p-4">
            <Skeleton className="mb-4 h-5 w-28 motion-reduce:animate-none" />
            <div className="space-y-6">
              {STYLE_CONTROLS.map(({ key }) => (
                <div key={key} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <Skeleton className="h-4 w-20 motion-reduce:animate-none" />
                    <Skeleton className="h-5 w-16 rounded-full motion-reduce:animate-none" />
                  </div>
                  <div className="flex h-6 items-center gap-3">
                    <Skeleton className="h-4 w-4 motion-reduce:animate-none" />
                    <Skeleton className="h-2 flex-1 rounded-full motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-4 motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card aria-hidden="true" className="border-none bg-muted/30 p-4">
            <Skeleton className="h-5 w-32 motion-reduce:animate-none" />
          </Card>
        </div>
      </ScrollArea>
      <div aria-hidden="true" className="shrink-0 border-t bg-background p-4">
        <div className={cn(COMPOSER_HEIGHT, "relative space-y-2 rounded-2xl border border-input p-4")}>
          <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
          <Skeleton className="h-4 w-1/2 motion-reduce:animate-none" />
          <Skeleton className="absolute bottom-[15px] right-[15px] h-9 w-9 rounded-full motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  )
}

type Props = {
  isGenerating: boolean
  contentStyle: ContentStyle
  setContentStyle: ContentStyleSetter
  expertise: string
  setExpertise: (value: string) => void
  interests: string
  setInterests: (value: string) => void
  topicsToAvoid: string
  setTopicsToAvoid: (value: string) => void
  aiPrompt: string
  setAiPrompt: (value: string) => void
  generateContent: (quickAction?: string) => void
}

export function ContentAiPanel({
  isGenerating,
  contentStyle,
  setContentStyle,
  expertise,
  setExpertise,
  interests,
  setInterests,
  topicsToAvoid,
  setTopicsToAvoid,
  aiPrompt,
  setAiPrompt,
  generateContent,
}: Props) {
  if (isGenerating) return <AiGenerationSkeleton />

  return (
    <div className="flex h-full flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-6 p-4">
          <div className="space-y-3">
            <Label className="text-base font-semibold">Quick Actions</Label>
            <div className="grid grid-cols-2 gap-2">
              {[
                ["improve", "✨", "Improve"],
                ["expand", "➕", "Expand"],
                ["style", "🎨", "Style"],
                ["summarize", "📝", "Summarize"],
              ].map(([action, icon, label]) => (
                <Button
                  key={action}
                  variant="outline"
                  size="sm"
                  className="w-full justify-start shadow-sm"
                  onClick={() => generateContent(action)}
                >
                  <span className="mr-2 text-base">{icon}</span>
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <Card className="border-none bg-muted/30">
            <CardContent className="p-0">
              <Collapsible defaultOpen>
                <CollapsibleTrigger className={SECTION_TRIGGER}>
                  <ChevronRight size={16} aria-hidden={true} className="motion-safe:transition-transform group-data-[state=open]:rotate-90" />
                  Style Controls
                </CollapsibleTrigger>
                <CollapsibleContent className="px-4 pb-4">
                  <div className="space-y-6">
                    {STYLE_CONTROLS.map(({ key, label, low, high }) => (
                      <div key={key} className="space-y-3">
                        <div className="flex items-center justify-between">
                          <Label className="text-sm font-medium">{label}</Label>
                          <Badge variant="secondary" className="text-xs">
                            {contentStyleLabels[key](contentStyle[key])}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-base text-muted-foreground">{low}</span>
                          <Slider
                            value={[contentStyle[key]]}
                            onValueChange={([value]) => setContentStyle((previous) => ({ ...previous, [key]: value }))}
                            max={100}
                            step={1}
                            className="w-full style-slider-thumb"
                          />
                          <span className="text-base text-muted-foreground">{high}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </CardContent>
          </Card>

          <Card className="border-none bg-muted/30">
            <CardContent className="p-0">
              <Collapsible>
                <CollapsibleTrigger className={SECTION_TRIGGER}>
                  <ChevronRight size={16} aria-hidden={true} className="motion-safe:transition-transform group-data-[state=open]:rotate-90" />
                  Personalization
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-6 px-4 pb-4">
                  {[
                    ["What I'm Good At", "List your key strengths, expertise areas, and what you're known for...", expertise, setExpertise],
                    ["Topics I'm Interested In", "List topics, industries, or areas you're passionate about...", interests, setInterests],
                    ["Topics to Avoid", "List topics, industries, or areas you want to avoid...", topicsToAvoid, setTopicsToAvoid],
                  ].map(([label, placeholder, value, setValue]) => (
                    <div key={label as string} className="space-y-2">
                      <Label className="text-sm font-medium">{label as string}</Label>
                      <Textarea
                        placeholder={placeholder as string}
                        className="min-h-[100px]"
                        value={value as string}
                        onChange={(event) => (setValue as (next: string) => void)(event.target.value)}
                      />
                    </div>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            </CardContent>
          </Card>
        </div>
      </ScrollArea>

      <div className="shrink-0 border-t bg-background p-4">
        <div className="relative w-full">
          <Label className="sr-only">AI Prompt</Label>
          <Textarea
            value={aiPrompt}
            onChange={(event) => setAiPrompt(event.target.value)}
            placeholder="Describe what you want the AI to do..."
            className={cn(COMPOSER_HEIGHT, "block w-full resize-none rounded-2xl border border-input bg-background/80 py-4 pl-4 pr-[54px] text-base backdrop-blur-md transition-all duration-300 ease-in-out focus-visible:ring-1 focus-visible:ring-primary focus-visible:ring-inset")}
            style={{ paddingBottom: "50px" }}
          />
          <div className="absolute bottom-[15px] right-[15px] z-10">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={!aiPrompt.trim()}
              onClick={() => generateContent()}
              className={cn(
                "h-9 w-9 rounded-full transition-[background-color,box-shadow] duration-200",
                aiPrompt.trim()
                  ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground hover:shadow-lg hover:shadow-primary/25"
                  : "text-muted-foreground hover:bg-transparent",
              )}
            >
              <ChevronRight size={20} aria-hidden={true} className="[&_svg]:stroke-2" />
              <span className="sr-only">Generate Content</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
