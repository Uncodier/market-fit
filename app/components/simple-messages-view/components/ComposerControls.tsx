import { Button } from '@/app/components/ui/button'
import { ArrowUp } from '@/app/components/ui/icons'

export { ComposerTextarea } from './ComposerTextarea'

export function ComposerSendButton({ disabled, screenBound }: { disabled: boolean; screenBound?: boolean }) {
  // Screen-bound turns are authorized by the private endpoint, not generic table-update permissions.
  return <Button type="submit" size="icon" disabled={disabled} data-permission={screenBound ? 'allow' : undefined}
    className="composer-send-button h-[35.1px] w-[35.1px] shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:opacity-50">
    <ArrowUp className="h-4.5 w-4.5" /><span className="sr-only">Send</span>
  </Button>
}