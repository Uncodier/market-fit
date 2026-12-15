'use client'

import { useState, type ReactElement, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { BookOpen, X } from '@/app/components/ui/icons'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/app/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { TooltipProvider } from '@/app/components/ui/tooltip'
import { FaqQuestions, FaqQuestionTooltip, GuideInstructions } from './FaqQuestions'
import { cn } from '@/lib/utils'
import type { AssistantAction } from './assistant-actions'
import type { ScreenFaq } from './faq-types'

const optionStyle = 'flex h-full min-h-11 w-full min-w-0 items-center justify-center rounded-lg bg-background px-2.5 py-2 text-center text-[13px] leading-snug whitespace-normal shadow-none ring-1 ring-inset ring-border/70 transition-colors hover:bg-accent/60 hover:ring-border'
const optionRows = 'grid grid-cols-1 gap-1.5'
const tabStyle = 'rounded-md px-2.5 py-1 text-xs data-[state=active]:shadow-sm'
const inlineLimit = 4

function GuidePopover({ title, trigger, questionTooltip = false, children }: {
  title: string; trigger: (label: ReactNode) => ReactElement; questionTooltip?: boolean; children: ReactNode
}) {
  const renderTrigger = (label: ReactNode) => <PopoverTrigger asChild>{trigger(label)}</PopoverTrigger>
  return <Popover>
    {questionTooltip ? <FaqQuestionTooltip question={title}>{renderTrigger}</FaqQuestionTooltip> : renderTrigger(title)}
    <PopoverContent side="top" align="center" sideOffset={8} aria-label={title}
      className="w-[min(20rem,var(--radix-popover-content-available-width))] max-h-[min(24rem,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain rounded-xl p-0 shadow-lg">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-popover px-3 py-2">
        <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h3 className="flex-1 text-sm font-semibold leading-snug">{title}</h3>
        <PopoverClose asChild><Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" aria-label="Close guide">
          <X className="size-3.5" aria-hidden />
        </Button></PopoverClose>
      </div>
      <div className="px-3 py-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </PopoverContent>
  </Popover>
}

export function AssistantShortcuts({ actions, guide, onPick, preview = false, activePrompt, disabled = false, compact = false }: {
  actions?: readonly AssistantAction[]
  guide?: ScreenFaq
  onPick?: (prompt: string) => void
  preview?: boolean
  activePrompt?: string
  disabled?: boolean
  compact?: boolean
}) {
  const [tab, setTab] = useState('actions')
  if ((!actions?.length || compact) && !guide?.entries.length) return null
  const prompts = compact ? [] : actions ?? []
  const tasks = guide?.entries ?? []
  const category = prompts.length && tasks.length ? tab : prompts.length ? 'actions' : 'faq'
  const actionButton = ({ label, detail, prompt }: AssistantAction) => <Button key={label} type="button" variant="ghost"
      className={cn(optionStyle, activePrompt === prompt && 'bg-primary/5 ring-primary/35')}
      disabled={disabled} aria-pressed={preview ? activePrompt === prompt : undefined} title={detail} onClick={() => onPick?.(prompt)}>
      {label}
    </Button>
  const actionOptions = <div className={optionRows}>
    {prompts.slice(0, inlineLimit).map(actionButton)}
  </div>
  const guideOptions = <div className={optionRows}>
    {tasks.slice(0, inlineLimit).map(entry => <GuideOption key={entry[0]} entry={entry} />)}
  </div>
  const total = category === 'actions' ? prompts.length : tasks.length
  const showAll = total > (compact ? 0 : inlineLimit) && <GuidePopover key={category}
    title={category === 'actions' ? 'All quick actions' : `${guide?.title} guides`} trigger={() =>
      <Button type="button" variant="ghost" size="sm" className="min-h-7 max-w-full rounded-md px-1 py-0 text-xs text-muted-foreground">Show all</Button>
    }>{category === 'actions' ? <div className={optionRows}>{prompts.map(action =>
      <PopoverClose key={action.label} asChild>{actionButton(action)}</PopoverClose>)}</div> : guide && <FaqQuestions faq={guide} />}</GuidePopover>

  return <TooltipProvider><section aria-label="Quick start" data-assistant-shortcuts="" className={compact ? 'flex justify-end' : 'mx-auto w-full rounded-xl border border-border/60 bg-muted/35 p-2'}>
    {compact ? showAll : prompts.length && tasks.length ? <Tabs value={tab} onValueChange={setTab}>
      <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
        <TabsList aria-label="Quick start categories" className="col-start-2 h-8 rounded-lg bg-muted p-0.5">
          <TabsTrigger value="actions" className={tabStyle}>Quick actions</TabsTrigger>
          <TabsTrigger value="faq" className={tabStyle}>FAQ</TabsTrigger>
        </TabsList>
        <div className="col-start-3 flex min-w-0 justify-end">{showAll}</div>
      </div>
      <TabsContent value="actions" className="mt-0 rounded-lg">{actionOptions}</TabsContent>
      <TabsContent value="faq" className="mt-0 rounded-lg">{guideOptions}</TabsContent>
    </Tabs> : <>
      <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2 px-0.5">
        <h2 className="text-xs font-semibold text-muted-foreground">{prompts.length ? 'Quick actions' : 'FAQ'}</h2>
        {showAll}
      </div>
      {prompts.length ? actionOptions : guideOptions}
    </>}
    {!compact && preview && <p className="px-0.5 pt-1.5 text-center text-xs text-muted-foreground">Preview only · Nothing is sent</p>}
  </section></TooltipProvider>
}

function GuideOption({ entry: [task, instructions] }: { entry: ScreenFaq['entries'][number] }) {
  return <GuidePopover title={task} questionTooltip trigger={label =>
    <Button type="button" variant="ghost" className={optionStyle}>{label}</Button>
  }><GuideInstructions instructions={instructions} /></GuidePopover>
}