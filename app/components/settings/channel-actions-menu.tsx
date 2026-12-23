"use client"

import Link from "next/link"
import { useRef, type RefObject } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { MoreHorizontal, Pencil, Repeat, Trash2 } from "@/app/components/ui/icons"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu"

type Props = {
  label: string
  trigger: RefObject<HTMLButtonElement | null>
  agentId?: string
  canChange: boolean
  onChange?: () => void
  onRemove?: () => void
}

export function ChannelActionsMenu({ label, trigger, agentId, canChange, onChange, onRemove }: Props) {
  const { t } = useLocalization()
  const nextDialog = useRef<(() => void) | null>(null)
  const caption = t("settings.channelAgent.actions", { channel: label })
  const item = "cursor-pointer gap-2.5 rounded-md px-3 py-2.5"
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} type="button" variant="ghost" size="icon" aria-label={caption}
          className="h-9 w-9 text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground">
          <MoreHorizontal size={20} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} collisionPadding={12} aria-label={caption}
        className="min-w-48 max-w-[calc(100vw-24px)] rounded-xl p-1.5"
        onCloseAutoFocus={event => {
          // Finish closing the menu before handing focus to a modal.
          const show = nextDialog.current
          nextDialog.current = null
          if (!show) return
          event.preventDefault()
          trigger.current?.focus()
          show()
        }}>
        {onChange && <>
          {agentId ? (
            <DropdownMenuItem asChild className={item}>
              <Link href={`/agents/${agentId}`} prefetch={false}>
                <Pencil size={16} aria-hidden />{t("settings.channelAgent.edit")}
              </Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem disabled className={item}>
              <Pencil size={16} aria-hidden />{t("settings.channelAgent.edit")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={!canChange} className={item} onSelect={() => { nextDialog.current = onChange }}>
            <Repeat size={16} aria-hidden />{t("settings.channelAgent.change")}
          </DropdownMenuItem>
        </>}
        {onRemove && <>
          {onChange && <DropdownMenuSeparator />}
          <DropdownMenuItem className={`${item} text-destructive focus:bg-destructive/10 focus:text-destructive`}
            onSelect={() => { nextDialog.current = onRemove }}>
            <Trash2 size={16} aria-hidden />{t("settings.channelAgent.remove")}
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}