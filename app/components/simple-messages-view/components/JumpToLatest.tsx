import { Button } from '@/app/components/ui/button'
import { ChevronDown } from '@/app/components/ui/icons'

export function JumpToLatest({ visible, onClick }: { visible: boolean; onClick: () => void }) {
  return <Button type="button" variant="secondary" size="sm"
    className="shadow-md gap-1.5 rounded-full border border-border/80 bg-background/95 backdrop-blur-sm"
    onClick={onClick} aria-label="Jump to latest log" disabled={!visible} tabIndex={visible ? 0 : -1}>
    <ChevronDown size={16} className="opacity-80" aria-hidden /> Latest
  </Button>
}
