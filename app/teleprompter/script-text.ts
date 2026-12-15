export function scriptText(source: string) {
  // Parse into an inert template: script markup is never mounted in the page.
  const template = document.createElement("template")
  template.innerHTML = source
  const fragment = template.content
  fragment.querySelectorAll("script, style").forEach(node => node.remove())
  fragment.querySelectorAll("br").forEach(node => node.replaceWith("\n"))
  fragment.querySelectorAll("p, div, li, blockquote, h1, h2, h3, h4, h5, h6").forEach(node => node.append("\n"))
  const plainText = (fragment.textContent || "").trim()
  return { plainText, wordCount: plainText.match(/\S+/g)?.length ?? 0 }
}