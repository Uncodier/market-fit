import { printHtml } from "@/lib/printer/transports/browser-print"
import removeMarkdown from "remove-markdown"

export type RecordOutputFormat = "print" | "pdf" | "markdown"
export type RecordOutputDocument = {
  paperSize?: "A4" | "Letter" | "Legal"
  title: string
  metadata: string[]
  description: string
  fields: { label: string; value: string }[]
  insights?: string[]
}

type Block = { tag: "h1" | "h2" | "p" | "li"; text: string }

function* blocks(doc: RecordOutputDocument): Generator<Block> {
  yield { tag: "h1", text: doc.title }
  for (const text of doc.metadata) yield { tag: "p", text }
  if (doc.description) {
    yield { tag: "h2", text: "Description" }
    yield { tag: "p", text: removeMarkdown(doc.description, { stripListLeaders: false }) }
  }
  const fields = doc.fields.map(({ label, value }) => `${label}: ${value}`)
  for (const [heading, items] of [["Fields", fields], ["Insights", doc.insights]] as const) {
    if (!items?.length) continue
    yield { tag: "h2", text: heading }
    for (const text of items) yield { tag: "li", text }
  }
}

function markdownCell(text: string) {
  // Entity-encode inline Markdown punctuation so field text cannot break table cells.
  return text.replace(/[&<>|\\`*_~\[\]]/g, char => `&#${char.charCodeAt(0)};`)
    .replace(/\r\n|[\r\n\u2028\u2029]/g, "<br>")
}

function markdown(doc: RecordOutputDocument) {
  const sections = [`# ${doc.title}`, ...doc.metadata]
  if (doc.fields.length) {
    const rows = doc.fields.map(({ label, value }) => `| **${markdownCell(label)}** | ${markdownCell(value)} |`)
    sections.push("## Fields", ["| Field | Value |", "| --- | --- |", ...rows].join("\n"))
  }
  if (doc.description) sections.push("## Description", doc.description)
  if (doc.insights?.length) sections.push("## Insights", doc.insights.map(text => `- ${text}`).join("\n"))
  return sections.join("\n\n") + "\n"
}

function printRecord(doc: RecordOutputDocument) {
  const page = document.implementation.createHTMLDocument(doc.title)
  const style = page.createElement("style")
  style.textContent = `@page { margin: 18mm; }
    body { font: 11pt/1.5 sans-serif; color: #151515; overflow-wrap: anywhere; }
    h1, h2 { line-height: 1.2; break-after: avoid; }
    h2 { font-size: 14pt; border-bottom: 1px solid #ccc; }
    p, li { white-space: pre-wrap; }`
  page.head.append(style)
  let list: HTMLUListElement | undefined
  for (const { tag, text } of blocks(doc)) {
    const node = page.createElement(tag)
    node.textContent = text
    if (tag === "li") {
      if (!list) page.body.append(list = page.createElement("ul"))
      list.append(node)
    } else {
      list = undefined
      page.body.append(node)
    }
  }
  return printHtml("<!doctype html>" + page.documentElement.outerHTML)
}

function* documentBlocks(docs: RecordOutputDocument[]) {
  for (const doc of docs) yield* blocks(doc)
}

export async function recordsPdfBlob(docs: RecordOutputDocument[]) {
  const { PDFDocument, PageSizes, StandardFonts } = await import("pdf-lib")
  const pdf = await PDFDocument.create()
  pdf.setTitle(docs.length === 1 ? docs[0].title : "Records")
  const normal = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const supported = new Set(normal.getCharacterSet())
  const margin = 48
  const format = PageSizes[docs.length === 1 ? docs[0].paperSize ?? "A4" : "A4"]
  let page = pdf.addPage(format)
  let y = page.getHeight() - margin

  for (const { tag, text } of documentBlocks(docs)) {
    if (tag === "h1" && y < page.getHeight() - margin) {
      page = pdf.addPage(format)
      y = page.getHeight() - margin
    }
    const size = tag === "h1" ? 22 : tag === "h2" ? 15 : 11
    const font = tag === "h1" || tag === "h2" ? bold : normal
    const width = page.getWidth() - 2 * margin
    const flush = (line: string) => {
      if (y - size < margin) {
        page = pdf.addPage(format)
        y = page.getHeight() - margin
      }
      if (line) page.drawText(line, { x: margin, y: y - size, size, font })
      y -= size + 4
    }
    // Standard PDF fonts use WinAnsi. Keep unsupported code points identifiable
    // instead of silently dropping names or failing partway through a document.
    const value = (tag === "li" ? "• " : "") + text.normalize("NFC")
    for (const paragraph of value.split(/\r\n|[\r\n\u2028\u2029]/u)) {
      let line = ""
      let used = 0
      for (const raw of paragraph.match(/\S+/gu) ?? []) {
        const word = Array.from(raw, char => {
          const cp = char.codePointAt(0)!
          return supported.has(cp) ? char : `[U+${cp.toString(16).toUpperCase()}]`
        }).join("")
        if (line) {
          if (used + font.widthOfTextAtSize(" " + word, size) > width) {
            flush(line)
            line = ""
            used = 0
          } else {
            line += " "
            used += font.widthOfTextAtSize(" ", size)
          }
        }
        // Split oversized tokens too (URLs, identifiers, and code-point fallbacks).
        for (const char of word) {
          const advance = font.widthOfTextAtSize(char, size)
          if (used + advance > width) {
            flush(line)
            line = ""
            used = 0
          }
          line += char
          used += advance
        }
      }
      flush(line)
    }
    y -= tag === "li" ? 2 : 6
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" })
}

export async function writeRecordOutput(format: RecordOutputFormat, doc: RecordOutputDocument): Promise<void> {
  if (format === "print") return printRecord(doc)
  const blob = format === "pdf" ? await recordsPdfBlob([doc]) : new Blob([markdown(doc)], { type: "text/markdown;charset=utf-8" })
  const stem = doc.title.replace(/[^\p{L}\p{N} _-]+/gu, "-").trim().slice(0, 100).replace(/^[- ]+|[- ]+$/g, "") || "record"
  downloadRecordFile(blob, `${stem}.${format === "pdf" ? "pdf" : "md"}`)
}

export function downloadRecordFile(blob: Blob, filename: string) {
  const link = document.createElement("a")
  link.download = filename
  link.href = URL.createObjectURL(blob)
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
}