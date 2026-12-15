import { publicPromptImageUrl } from "@/app/lib/image-utils"

interface AIFieldPreviewProps {
  promptTemplate?: string
  savedValue?: string
  fieldName: string
  siteId: string
}

export function AIFieldPreview({ promptTemplate, savedValue, fieldName, siteId }: AIFieldPreviewProps) {
  if (typeof savedValue !== "string" || !savedValue.trim()) return null

  const finalPrompt = (promptTemplate || "Generate an image about: {value}").replace(/{value}/g, savedValue)
  const imageUrl = publicPromptImageUrl(finalPrompt, 512, siteId)

  return (
    <figure className="mx-2 my-3 space-y-2">
      <div className="rounded-lg overflow-hidden border border-border/50 bg-muted/30">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={`AI generated preview for ${fieldName}`}
          width={512}
          height={512}
          className="block aspect-square h-auto w-full object-contain"
          loading="lazy"
        />
      </div>
      <figcaption className="break-words text-center text-xs text-muted-foreground">{fieldName}</figcaption>
    </figure>
  )
}
