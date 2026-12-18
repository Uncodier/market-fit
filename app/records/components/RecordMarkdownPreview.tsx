import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

const proseClass = "prose prose-sm max-w-none break-words dark:prose-invert [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"

export function RecordMarkdownPreview({ markdown }: { markdown: string }) {
  // Only admit the alignment wrapper written by the Record editor. Its content
  // still goes through ReactMarkdown with raw HTML and remote images disabled.
  const blocks = markdown.split(/(^<(?:p|h[1-6]) style="text-align: (?:center|right|justify)">[^\n]*<\/(?:p|h[1-6])>$)/m)
  return <div className={`${proseClass} overflow-x-auto`}>
    {blocks.map((block, index) => {
      const aligned = /^<(p|h[1-6]) style="text-align: (center|right|justify)">([^\n]*)<\/\1>$/.exec(block)
      const render = (text: string) => <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]}>{text}</ReactMarkdown>
      if (!aligned || index % 2 === 0) return <div key={index} className="contents">{render(block)}</div>
      const [, tag, align, text] = aligned
      const prefix = tag === "p" ? "" : `${"#".repeat(Number(tag[1]))} `
      const Tag = tag as "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
      return <ReactMarkdown key={index} skipHtml disallowedElements={["img"]} remarkPlugins={[remarkGfm]}
        components={{ [Tag]: ({ children }: { children?: React.ReactNode }) => <Tag style={{ textAlign: align as "center" | "right" | "justify" }}>{children}</Tag> }}>
        {prefix + text}
      </ReactMarkdown>
    })}
  </div>
}
