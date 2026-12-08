"use client"

import React, { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { getContentById, updateContent, type ContentItem } from "@/app/content/actions"
import { LoadingScreen } from "../LoadingScreen"
import { Reader } from "../Reader"
import { scriptText } from "../script-text"

export default function TeleprompterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params)
  const router = useRouter()
  const [content, setContent] = useState<ContentItem | null>(null)
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const result = await getContentById(id)
        if (cancelled) return
        if (!result.content || result.error) throw new Error(result.error || "Content not found")
        if (result.content.type !== "video" && result.content.type !== "podcast") {
          throw new Error("Teleprompter is only available for video and podcast content")
        }
        setContent(result.content)
      } catch (error) {
        if (cancelled) return
        toast.error(error instanceof Error ? error.message : "Failed to load content")
        router.push(`/content/${id}`)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [id, router])
  if (content?.id !== id) return <LoadingScreen />
  const item = content
  return <Reader key={id} initialText={scriptText(item.text || item.content || "").plainText}
    title={item.title} contentType={item.type} siteId={item.site_id} contentId={id}
    onSave={async text => {
      // The content editor accepts markup; keep pasted script text literal when reopened.
      const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      const result = await updateContent({ contentId: id, title: item.title, text: escaped, expectedUpdatedAt: item.updated_at })
      if (result.error || !result.content) throw new Error(result.error || "Could not save the script")
      setContent(result.content)
    }} />
}
