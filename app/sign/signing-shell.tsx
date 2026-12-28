'use client'

import type { ReactNode } from 'react'
import { MakinariIsotype } from '@/app/components/ui/makinari-isotype'
import { Badge } from '@/app/components/ui/badge'
import { ShieldCheck } from '@/app/components/ui/icons'
import { EntityAvatar } from '@/app/components/documents/document-list'
import { Card } from '@/app/components/ui/card'
import type { Party } from '@/app/contracts/signing/schema'

type Props={title:string;recipient?:Pick<Party,'name'|'role'>;preview?:ReactNode;document?:ReactNode;children:ReactNode;action?:ReactNode}

export function SigningShell({title,recipient,preview,document,children,action}:Props) {
  return <div className="min-h-dvh bg-muted/40 text-foreground [--sign-header:4.5rem]">
    <header className="sticky top-0 z-20 border-b bg-background">
      <div className="mx-auto flex h-[var(--sign-header)] max-w-[1360px] items-center gap-3 px-4 lg:px-8">
        <MakinariIsotype height={30} loading="eager"/>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold sm:text-lg" title={title}>{title}</h1>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck aria-hidden className="size-3.5"/>{preview?'Recipient preview':'Electronic signature'}
          </p>
        </div>
        {action}
      </div>
    </header>
    {preview}
    {document ? <div className="mx-auto grid max-w-[1360px] items-start gap-4 px-3 py-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-6 lg:px-8 lg:py-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="min-w-0" aria-label="Agreement document">{document}</section>
      <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto" aria-label="Signing panel">
        <Card className="min-w-0 space-y-5 rounded-xl p-4 sm:p-5">
          {recipient && <div className="flex items-center gap-3 border-b pb-4">
            <EntityAvatar name={recipient.name}/>
            <div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{preview?'Previewing as':'Recipient'}</p>
              <p className="break-words text-sm font-semibold">{recipient.name}</p></div>
            <Badge variant="secondary" className="capitalize">{recipient.role}</Badge>
          </div>}
          {children}
        </Card>
      </aside>
    </div> : <div className="mx-auto max-w-lg px-4 py-12 sm:py-24"><Card className="space-y-5 rounded-xl p-6 sm:p-8">{children}</Card></div>}
  </div>
}