import { useId, useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { MessageSquare } from "@/app/components/ui/icons"
import { Textarea } from "@/app/components/ui/textarea"
import { useLocalization } from "@/app/context/LocalizationContext"
import { addRecordCategoryComment, getRecordCategoryComments } from "../category-presentation-actions"
import { CATEGORY_COMMENT_LIMIT, CATEGORY_COMMENT_PAGE_SIZE, type RecordCategoryComment } from "../lib/category-presentation"

type Props = { categoryId: string; canEdit: boolean; className: string }
type Thread = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; comments: RecordCategoryComment[] }

// The parent keys this component by category and access. A dismissed dialog also
// invalidates its read, so reopening cannot resurrect an older response.
export function CategoryHeaderComments({ categoryId, canEdit, className }: Props) {
  const { t, locale } = useLocalization()
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [thread, setThread] = useState<Thread>({ status: "loading" })
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)
  const request = useRef(0)
  const sending = useRef(false)

  async function read() {
    const id = ++request.current
    setThread({ status: "loading" })
    try {
      const result = await getRecordCategoryComments(categoryId)
      if (id !== request.current) return
      setThread(result.comments ? { status: "ready", comments: result.comments } : { status: "error", error: result.error })
    } catch {
      if (id === request.current) setThread({ status: "error", error: t("records.header.readFailed") })
    }
  }

  function changeOpen(next: boolean) {
    if (sending.current) return
    setOpen(next)
    setError(null)
    if (next) void read()
    else request.current++
  }

  async function post() {
    const body = draft.trim()
    if (sending.current || !canEdit || !body || body.length > CATEGORY_COMMENT_LIMIT || thread.status !== "ready") return
    sending.current = true
    setPosting(true)
    setError(null)
    try {
      const result = await addRecordCategoryComment(categoryId, body)
      if (result.comment) {
        const comment = result.comment
        setThread({ status: "ready", comments: [comment, ...thread.comments.filter(row => row.id !== comment.id)].slice(0, CATEGORY_COMMENT_PAGE_SIZE) })
        setDraft("")
      } else setError(result.error)
    } catch {
      setError(t("records.header.postFailed"))
    } finally {
      sending.current = false
      setPosting(false)
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" variant="ghost" size="sm" className={className}>
      <MessageSquare size={15} />{t(canEdit ? "records.header.addComment" : "records.header.comments")}
    </Button></DialogTrigger>
    <DialogContent size="sm" busy={posting}>
      <DialogHeader><DialogTitle>{t("records.header.comments")}</DialogTitle>
        <DialogDescription>{t("records.header.latest", { count: CATEGORY_COMMENT_PAGE_SIZE })}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        {canEdit && <form id={formId} className="space-y-2" onSubmit={event => { event.preventDefault(); void post() }}>
          <Textarea aria-label={t("records.header.writeComment")} placeholder={t("records.header.writeComment")}
            value={draft} onChange={event => setDraft(event.target.value)} maxLength={CATEGORY_COMMENT_LIMIT} disabled={posting} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </form>}
        {thread.status === "loading" ? <p role="status" className="text-sm text-muted-foreground">{t("common.loading")}</p>
          : thread.status === "error" ? <div><p role="alert" className="text-sm text-destructive">{thread.error}</p>
            <Button type="button" variant="ghost" size="sm" onClick={read}>{t("common.retry")}</Button></div>
          : thread.comments.length === 0 ? <p className="text-sm text-muted-foreground">{t("records.header.empty")}</p>
          : <ul aria-live="polite" className="divide-y">{thread.comments.map(comment => <li key={comment.id} className="space-y-1 py-3">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium">{t(comment.is_mine ? "records.header.you" : "records.header.member")}</span>
              <time dateTime={comment.created_at} className="text-xs text-muted-foreground">
                {new Date(comment.created_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </div>
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{comment.body}</p>
          </li>)}</ul>}
      </DialogBody>
      {canEdit && <DialogFooter>
        <Button type="submit" form={formId} size="sm" data-permission="update" disabled={posting || !draft.trim() || thread.status !== "ready"}>
          {t(posting ? "records.header.posting" : "records.header.post")}
        </Button>
      </DialogFooter>}
    </DialogContent>
  </Dialog>
}