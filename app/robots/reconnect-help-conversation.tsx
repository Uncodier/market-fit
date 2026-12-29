import { useState } from 'react'
import { validate as isUuid } from 'uuid'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { resolveInstanceIdParam } from '@/lib/navigation/robots-instance'

// Extract an address only. Never navigate to the pasted URL or forward its other parameters.
function parseAddress(value: string) {
  const text = value.trim()
  if (isUuid(text)) return text.toLowerCase()
  try {
    const url = new URL(text, window.location.origin)
    if (url.origin !== window.location.origin || url.pathname !== '/robots') return null
    const id = resolveInstanceIdParam(url.searchParams)
    return id && isUuid(id) ? id.toLowerCase() : null
  } catch {
    return null
  }
}

export function ReconnectHelpConversation({ previousId, reconnect, disabled }: {
  previousId?: string; reconnect: (id: string) => Promise<boolean>; disabled: boolean
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  async function submit(id: string | null) {
    if (!id) return setError('Use a Robots link from this site or a valid instance ID.')
    setError('')
    if (!await reconnect(id)) setError('Could not verify that conversation. Check that it is yours and open in this workspace.')
  }

  return <form className="flex w-full max-w-sm flex-col gap-3 border-t pt-4 text-center"
    onSubmit={event => { event.preventDefault(); void submit(parseAddress(value)) }}>
    {previousId && <Button type="button" size="sm" variant="outline" disabled={disabled}
      onClick={() => void submit(previousId)}>Reconnect previous conversation</Button>}
    <p className="text-muted-foreground">Open the conversation in <a href="/robots" target="_blank" rel="noopener noreferrer"
      className="underline">Robots</a> and paste its link to remember it for this Canvas on this browser.</p>
    <Input aria-label="Robots link or instance ID" placeholder="Robots link or instance ID" autoComplete="off"
      disabled={disabled} value={value} onChange={event => { setValue(event.target.value); setError('') }} />
    <Button type="submit" size="sm" disabled={disabled || !value.trim()}>Reconnect conversation</Button>
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </form>
}