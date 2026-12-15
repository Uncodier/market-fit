import { useFormContext } from "react-hook-form"
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "../ui/form"
import { CheckCircle, Heart, Lightbulb, MessageSquare, XCircle } from "../ui/icons"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader, SectionCardTitle } from "../ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import type { BrandingCardProps } from "./BrandingSection"
import { BrandListField } from "./BrandListField"
import type { SiteFormValues } from "./form-schema"

export function BrandVoiceCards({ savingCard, onSave }: BrandingCardProps) {
  const { control, formState: { isDirty } } = useFormContext<SiteFormValues>()
  return (
    <>
      <SectionCard id="voice-tone">
        <SectionCardHeader>
          <SectionCardTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5" />
            Voice and Tone
          </SectionCardTitle>
          <p className="text-sm text-muted-foreground">Define how your brand communicates with your audience</p>
        </SectionCardHeader>
        <SectionCardContent>
          <FormField
            control={control}
            name="branding.communication_style"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-sm font-medium text-foreground">Communication Style</FormLabel>
                <FormDescription>How should your brand communicate with customers?</FormDescription>
                <FormControl>
                  <Select value={field.value || "friendly"} onValueChange={field.onChange}>
                    <SelectTrigger className="h-11">
                      <SelectValue placeholder="Select communication style" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="formal">Formal</SelectItem>
                      <SelectItem value="casual">Casual</SelectItem>
                      <SelectItem value="friendly">Friendly</SelectItem>
                      <SelectItem value="professional">Professional</SelectItem>
                      <SelectItem value="playful">Playful</SelectItem>
                    </SelectContent>
                  </Select>
                </FormControl>
                <FormMessage className="text-xs mt-2" />
              </FormItem>
            )}
          />
          <BrandListField
            name="branding.personality_traits" label="Personality Traits"
            description="Key personality traits that define your brand" placeholder="Add personality trait..."
          />
          <BrandListField
            name="branding.emotions_to_evoke" label="Emotions to Evoke"
            description="What emotions should your brand evoke in customers?" placeholder="Add emotion..."
            badgeIcon={<Heart className="h-3 w-3" />}
          />
        </SectionCardContent>
        <SectionCardFooter dirty={isDirty} saving={savingCard === "voice-tone"} onSave={() => onSave("voice-tone")} />
      </SectionCard>

      <SectionCard id="brand-guidelines">
        <SectionCardHeader>
          <SectionCardTitle className="flex items-center gap-2">
            <Lightbulb className="h-5 w-5" />
            Brand Guidelines
          </SectionCardTitle>
          <p className="text-sm text-muted-foreground">Define what your brand should and shouldn&apos;t do</p>
        </SectionCardHeader>
        <SectionCardContent>
          <BrandListField
            name="branding.do_list" label="Brand Do's" description="Things your brand should always do" placeholder="Add a do..."
            labelIcon={<CheckCircle className="h-4 w-4 text-green-500" />}
            badgeIcon={<CheckCircle className="h-3 w-3 text-green-500 flex-shrink-0" />}
            badgeClassName="bg-green-50 text-green-700 border-green-200"
          />
          <BrandListField
            name="branding.dont_list" label="Brand Don'ts" description="Things your brand should never do" placeholder="Add a don't..."
            labelIcon={<XCircle className="h-4 w-4 text-red-500" />}
            badgeIcon={<XCircle className="h-3 w-3 text-red-500 flex-shrink-0" />}
            badgeVariant="destructive" badgeClassName="bg-red-50 text-red-700 border-red-200"
          />
          <div className="space-y-6 mt-8 pt-6 border-t dark:border-white/5 border-black/5">
            <BrandListField
              name="branding.preferred_phrases" label="Preferred Phrases"
              description="Phrases that align with your brand voice" placeholder="Add preferred phrase..."
              badgeVariant="outline"
            />
            <BrandListField
              name="branding.forbidden_words" label="Forbidden Words"
              description="Words that should never be used in your brand communication" placeholder="Add forbidden word..."
              badgeVariant="destructive" badgeClassName="bg-red-50 text-red-700 border-red-200"
            />
          </div>
        </SectionCardContent>
        <SectionCardFooter
          dirty={isDirty} saving={savingCard === "brand-guidelines"} onSave={() => onSave("brand-guidelines")}
        />
      </SectionCard>
    </>
  )
}
