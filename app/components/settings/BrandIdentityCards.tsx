import { useFormContext } from "react-hook-form"
import { Badge } from "../ui/badge"
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "../ui/form"
import { CheckCircle, Heart, Lightbulb, MessageSquare, Target } from "../ui/icons"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader, SectionCardTitle } from "../ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import { Textarea } from "../ui/textarea"
import type { BrandingCardProps } from "./BrandingSection"
import type { SiteFormValues } from "./form-schema"

const identityCards = [
  {
    id: "brand-essence", name: "branding.brand_essence", title: "Brand Essence", badge: "Core", icon: Target,
    description: "The core essence of your brand - Who are you?",
    placeholder: "We are...",
  },
  {
    id: "brand-personality", name: "branding.brand_personality", title: "Brand Personality", badge: "Identity", icon: Heart,
    description: "If your brand were a person, what would they be like?",
    placeholder: "We are confident, innovative, approachable...",
  },
  {
    id: "brand-benefits", name: "branding.brand_benefits", title: "Brand Benefits", badge: "Value", icon: Lightbulb,
    description: "What emotional and functional benefits do you provide?",
    placeholder: "Peace of mind, increased efficiency, better results...",
  },
  {
    id: "brand-attributes", name: "branding.brand_attributes", title: "Brand Attributes", badge: "Features", icon: CheckCircle,
    description: "What are the key features and characteristics of your offering?",
    placeholder: "24/7 support, advanced analytics, user-friendly interface...",
  },
  {
    id: "brand-values", name: "branding.brand_values", title: "Brand Values", badge: "Principles", icon: Heart,
    description: "What core values drive your brand?",
    placeholder: "Innovation, transparency, customer-centricity...",
  },
  {
    id: "brand-promise", name: "branding.brand_promise", title: "Brand Promise", badge: "Commitment", icon: MessageSquare,
    description: "What do you promise to deliver to your customers?",
    placeholder: "We promise to...",
  },
] as const

const BRAND_ARCHETYPES = [
  { value: "innocent", label: "Innocent", description: "Optimistic, honest, pure" },
  { value: "sage", label: "Sage", description: "Wise, intelligent, knowledgeable" },
  { value: "explorer", label: "Explorer", description: "Adventurous, pioneering, free" },
  { value: "outlaw", label: "Outlaw", description: "Rebellious, revolutionary, disruptive" },
  { value: "magician", label: "Magician", description: "Visionary, innovative, transformative" },
  { value: "hero", label: "Hero", description: "Courageous, determined, honorable" },
  { value: "lover", label: "Lover", description: "Passionate, committed, intimate" },
  { value: "jester", label: "Jester", description: "Playful, humorous, light-hearted" },
  { value: "everyman", label: "Everyman", description: "Relatable, down-to-earth, genuine" },
  { value: "caregiver", label: "Caregiver", description: "Caring, nurturing, selfless" },
  { value: "ruler", label: "Ruler", description: "Authoritative, responsible, leader" },
  { value: "creator", label: "Creator", description: "Creative, imaginative, artistic" },
]

function BrandArchetypeField() {
  const { control } = useFormContext<SiteFormValues>()
  return (
    <FormField
      control={control}
      name="branding.brand_archetype"
      render={({ field }) => (
        <FormItem>
          <FormLabel className="text-sm font-medium">Brand Archetype</FormLabel>
          <FormDescription>Choose the personality archetype that best represents your brand</FormDescription>
          <FormControl>
            <Select value={field.value || ""} onValueChange={field.onChange}>
              <SelectTrigger className="h-11">
                <SelectValue placeholder="Select brand archetype" />
              </SelectTrigger>
              <SelectContent>
                {BRAND_ARCHETYPES.map((archetype) => (
                  <SelectItem key={archetype.value} value={archetype.value}>
                    <div className="flex flex-col">
                      <span className="font-medium">{archetype.label}</span>
                      <span className="text-xs text-muted-foreground">{archetype.description}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

export function BrandIdentityCards({ savingCard, onSave }: BrandingCardProps) {
  const { control, formState: { isDirty } } = useFormContext<SiteFormValues>()
  return identityCards.map(({ id, name, title, badge, description, placeholder, icon: Icon }) => (
    <SectionCard key={id} id={id}>
      <SectionCardHeader>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <SectionCardTitle className="flex items-center gap-2">
              {title}
              <Badge variant="secondary" className="text-xs">{badge}</Badge>
            </SectionCardTitle>
            <p className="text-sm text-muted-foreground mt-1">{description}</p>
          </div>
        </div>
      </SectionCardHeader>
      <SectionCardContent>
        <FormField
          control={control}
          name={name}
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <Textarea
                  className="resize-none min-h-[72px] text-base"
                  placeholder={placeholder}
                  {...field}
                  value={field.value || ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {id === "brand-promise" && <BrandArchetypeField />}
      </SectionCardContent>
      <SectionCardFooter dirty={isDirty} saving={savingCard === id} onSave={() => onSave(id)} />
    </SectionCard>
  ))
}
