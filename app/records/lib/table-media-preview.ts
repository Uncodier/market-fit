// Table previews are local projections of a saved value, never metadata requests.
const scanLimit = 16_384
const maxUrlLength = 4096
const maxAvatars = 3
const imageExtension = /^(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i

function fileKind(extension: string) {
  if (imageExtension.test(extension)) return "image"
  if (/^(?:pdf|docx?|odt|rtf|txt|md|pptx?|odp)$/i.test(extension)) return "document"
  if (/^(?:xlsx?|csv|tsv|ods)$/i.test(extension)) return "sheet"
  if (/^(?:mp4|webm|mov|m4v|avi)$/i.test(extension)) return "video"
  if (/^(?:mp3|m4a|wav|ogg|flac|aac)$/i.test(extension)) return "audio"
  if (/^(?:zip|gz|tgz|tar|rar|7z)$/i.test(extension)) return "archive"
  return "file"
}

export function tableFilePreview(value: string) {
  if (value.length > maxUrlLength || !/^(?:https:\/\/|\/images\/)/i.test(value) || /[\s\\]/.test(value)) return null
  try {
    // Only static image paths may be relative. Never turn record text into an API/optimizer request.
    const local = value.startsWith("/")
    const url = new URL(value, "https://record.invalid")
    if (local && !url.pathname.startsWith("/images/")) return null
    if (url.username || url.password || url.port || !url.hostname.includes(".") || /^\d+(\.\d+){3}$/.test(url.hostname)
      || /\.(?:internal|localhost|local)\.?$/i.test(url.hostname) || /^\/(?:api|_next)(?:\/|$)/i.test(url.pathname)) return null
    const segment = url.pathname.split("/").pop()
    const name = segment ? decodeURIComponent(segment) : url.hostname
    const extension = segment ? /\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "" : ""
    const format = url.searchParams.get("fm") ?? url.searchParams.get("format") ?? ""
    return { src: local ? url.pathname + url.search + url.hash : url.href, name, kind: fileKind(extension || format) } as const
  } catch { return null }
}

export function shortCellText(text: string) {
  return text.length > 240 ? `${text.slice(0, 240)}…` : text
}

export function tableTextPreview(value: string) {
  const images: string[] = []
  const text = value.slice(0, scanLimit)
  if (!/(?:https:\/\/|\/images\/)/i.test(text)) return { images, extra: false, label: shortCellText(value) }

  // The document editor saves ![alt](url); also recognize pasted image tags and bare URLs.
  // Never insert stored HTML into the DOM. Bound both the scan and mounted image count.
  const tokens = /!\[([^\[\]\n]{0,512})\]\(<?([^\s<>()]+)>?(?:\s+"[^"\n]*")?\)|<img\b[^<>]{0,4608}>|(?<![\w/.:@%=-])(?:https:\/\/|\/images\/)[^\s<>"'()[\]]+/gi
  let extra = false
  const label = text.replace(tokens, (token: string, alt: string | undefined, markdownSrc: string | undefined, index: number) => {
    if (text.length < value.length && index + token.length === text.length) return token
    const tag = token[0] === "<"
    const src = markdownSrc ?? (tag
      ? /\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(token)?.slice(1).find(Boolean)?.replaceAll("&amp;", "&")
      : token.replace(/[.,;!]+$/, ""))
    if (!src) return token
    const file = tableFilePreview(src)
    if (!file || (!tag && !markdownSrc && file.kind !== "image")) return token
    if (!images.includes(file.src)) {
      if (images.length < maxAvatars) images.push(file.src)
      else extra = true
    }
    return alt || (tag || markdownSrc ? "" : token.slice(src.length))
  })
  return { images, extra, label: images.length ? shortCellText(label.trim() || "Images") : shortCellText(value) }
}