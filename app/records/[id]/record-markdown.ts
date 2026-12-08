export function htmlToMarkdown(html: string, options?: { documentBlocks?: boolean }): string {
  if (!html) return ""
  try {
    const container = document.createElement("div")
    container.innerHTML = html
    const visit = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent || ""
      if (node.nodeType !== Node.ELEMENT_NODE) return ""
      const element = node as Element
      if (options?.documentBlocks) {
        if (element.tagName === "PRE") {
          const code = element.textContent || ""
          const fence = "`".repeat(Math.max(3, ...Array.from(code.matchAll(/`+/g), match => match[0].length + 1)))
          return `${fence}\n${code}\n${fence}\n\n`
        }
        if (element.tagName === "HR") return "---\n\n"
      }
      const children = Array.from(element.childNodes).map(visit).join("")
      switch (element.tagName.toLowerCase()) {
        case "h1": return serializeMarkdownBlock(element, children, "# ")
        case "h2": return serializeMarkdownBlock(element, children, "## ")
        case "h3": return serializeMarkdownBlock(element, children, "### ")
        case "h4": case "h5": case "h6":
          return options?.documentBlocks ? serializeMarkdownBlock(element, children, `${"#".repeat(Number(element.tagName[1]))} `) : children
        case "p": return serializeMarkdownBlock(element, children)
        case "strong":
        case "b": return `**${children}**`
        case "em":
        case "i": return `*${children}*`
        case "ul":
        case "ol": return `${children}\n`
        case "li": {
          const parent = element.parentElement
          const item = options?.documentBlocks ? children.trim().replace(/\n{2,}/g, "\n\n  ") : children
          if (parent?.tagName.toLowerCase() === "ol") {
            return `${Array.from(parent.children).indexOf(element) + 1}. ${item}\n`
          }
          return `- ${item}\n`
        }
        case "blockquote": return `> ${options?.documentBlocks ? children.trimEnd().replace(/\n/g, "\n> ") : children}\n\n`
        case "s": return options?.documentBlocks ? `~~${children}~~` : children
        case "code": return `\`${children}\``
        case "pre": return `\`\`\`\n${children}\n\`\`\`\n\n`
        case "a": {
          const href = element.getAttribute("href")
          return href ? `[${children}](${href})` : children
        }
        case "img": {
          const src = element.getAttribute("src")
          const alt = element.getAttribute("alt") || ""
          return src ? `![${alt}](${src})` : ""
        }
        case "br": return "\n"
        default: return children
      }
    }
    return visit(container).replace(/\n{3,}/g, "\n\n").trim()
  } catch {
    return html
  }
}

function serializeMarkdownBlock(element: Element, children: string, prefix = "") {
  const alignment = (element as HTMLElement).style.textAlign
  if (alignment && alignment !== "left") {
    const tag = element.tagName.toLowerCase()
    return `<${tag} style="text-align: ${alignment}">${children}</${tag}>\n\n`
  }
  return `${prefix}${children}\n\n`
}
