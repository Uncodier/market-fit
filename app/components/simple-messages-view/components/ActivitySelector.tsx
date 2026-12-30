import { ChevronDown, MessageSquare, Image as ImageIcon, PlayCircle, File, ListTodo, Zap, Smartphone, Monitor } from '@/app/components/ui/icons'
import { Button } from '@/app/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'

const ACTIVITIES = [
  { id: 'ask', label: 'Ask', Icon: MessageSquare, color: 'text-blue-600' },
  { id: 'plan', label: 'Plan', Icon: ListTodo, color: 'text-purple-600' },
  { id: 'generate-image', label: 'Generate Image', Icon: ImageIcon, color: 'text-green-600' },
  { id: 'generate-video', label: 'Generate Video', Icon: PlayCircle, color: 'text-red-600' },
  { id: 'create-automation', label: 'Create Automation', Icon: Zap, color: 'text-yellow-600' },
  { id: 'create-app', label: 'Create App', Icon: Smartphone, color: 'text-sky-600' },
  { id: 'create-presentation', label: 'Create Presentation', Icon: Monitor, color: 'text-indigo-600' },
  { id: 'create-document', label: 'Create Document', Icon: File, color: 'text-teal-600' },
] as const

interface ActivitySelectorProps {
  selectedActivity: string
  onActivityChange: (activity: string) => void
}

export function ActivitySelector({ selectedActivity, onActivityChange }: ActivitySelectorProps) {
  const selected = ACTIVITIES.find(activity => activity.id === selectedActivity) ?? ACTIVITIES[0]
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="secondary" size="sm" title={selected.label}
        className={`h-8 w-auto gap-1.5 px-2 md:px-3 ${selected.id === 'ask' ? '' : 'md:w-40'}`}>
        <span data-activity-icon><selected.Icon size={16} className={selected.color} aria-hidden /></span>
        <span className="truncate">{selected.label}</span>
        <ChevronDown size={13} aria-hidden />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" collisionPadding={12}
      className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
      {ACTIVITIES.map(({ id, label, Icon, color }) => <DropdownMenuItem key={id} onSelect={() => onActivityChange(id)}>
        <Icon size={16} className={`mr-2 ${color}`} aria-hidden />{label}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>
}