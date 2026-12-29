import type { MouseEventHandler } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/app/components/ui/avatar'
import { cn } from '@/lib/utils'

interface TaskPersonAvatarProps {
  name?: string | null
  src?: string | null
  className?: string
  onClick?: MouseEventHandler<HTMLSpanElement>
}

export function TaskPersonAvatar({ name, src, className, onClick }: TaskPersonAvatarProps) {
  const label = name?.trim()
  const initials = label?.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase()
  const photo = src?.trim()
  return (
    <Avatar key={photo} className={cn('text-sm', className)} onClick={onClick} title={label || undefined}>
      {photo && <AvatarImage src={photo} alt={label || ''} />}
      <AvatarFallback className="bg-primary/10 text-foreground">{initials || '👤'}</AvatarFallback>
    </Avatar>
  )
}