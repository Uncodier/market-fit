"use client"

import { Avatar, AvatarFallback } from "@/app/components/ui/avatar"
import { Check } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { TaskPersonAvatar } from './TaskPersonAvatar'

interface TaskSelectionAvatarProps {
  assigneeName?: string
  assigneeAvatarUrl?: string
  leadName?: string
  isSelected: boolean
  onToggle: (e: React.MouseEvent) => void
  size?: "sm" | "md"
}

const SIZE_CLASSES = {
  sm: "h-6 w-6",
  md: "h-[39px] w-[39px]",
}

const CHECK_ICON_SIZE = {
  sm: "h-3 w-3",
  md: "h-4 w-4",
}

export function TaskSelectionAvatar({
  assigneeName,
  assigneeAvatarUrl,
  leadName,
  isSelected,
  onToggle,
  size = "md",
}: TaskSelectionAvatarProps) {
  const className = cn(SIZE_CLASSES[size], 'cursor-pointer border text-xs transition-all')
  if (!isSelected) {
    return <TaskPersonAvatar name={assigneeName?.trim() || leadName} src={assigneeAvatarUrl}
      className={cn(className, 'border-primary/10 hover:ring-2 hover:ring-primary/20')} onClick={onToggle} />
  }

  return (
    <Avatar className={cn(className, 'border-primary ring-2 ring-primary')} onClick={onToggle}>
      <AvatarFallback className="bg-primary text-primary-foreground">
        <Check className={CHECK_ICON_SIZE[size]} />
      </AvatarFallback>
    </Avatar>
  )
}
