import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Accordion, AccordionContent, AccordionHeader, AccordionItem, AccordionTrigger } from '@/app/components/ui/accordion'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/app/components/ui/tooltip'
import type { ScreenFaq } from './faq-types'

export function FaqQuestionTooltip({ question, children }: { question: string; children: (label: ReactNode) => ReactElement }) {
  const label = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)

  return <Tooltip open={open} onOpenChange={nextOpen => {
    const element = label.current
    setOpen(nextOpen && !!element && element.scrollWidth > element.clientWidth)
  }}>
    <TooltipTrigger asChild>{children(<span ref={label} className="min-w-0 truncate">{question}</span>)}</TooltipTrigger>
    <TooltipContent collisionPadding={12} className="max-w-[min(20rem,var(--radix-tooltip-content-available-width))] whitespace-normal break-words">
      {question}
    </TooltipContent>
  </Tooltip>
}

export function GuideInstructions({ instructions }: { instructions: ScreenFaq['entries'][number][1] }) {
  return typeof instructions === 'string' ? <p>{instructions}</p> : <ol className="list-decimal space-y-2 pl-5 marker:font-medium marker:text-foreground">
    {instructions.map(step => <li key={step} className="pl-1">{step}</li>)}
  </ol>
}

export function FaqQuestions({ faq }: { faq: ScreenFaq }) {
  return <Accordion type="single" collapsible className="space-y-2">
    {faq.entries.map(([task, instructions]) => <AccordionItem key={task} value={task} className="rounded-xl border bg-card">
      <AccordionHeader><FaqQuestionTooltip question={task}>{label =>
        <AccordionTrigger className="min-w-0 gap-3 px-3 py-3 text-left text-sm hover:bg-muted/40 hover:no-underline">{label}</AccordionTrigger>
      }</FaqQuestionTooltip></AccordionHeader>
      <AccordionContent className="px-3 leading-relaxed text-muted-foreground">
        <GuideInstructions instructions={instructions} />
      </AccordionContent>
    </AccordionItem>)}
  </Accordion>
}