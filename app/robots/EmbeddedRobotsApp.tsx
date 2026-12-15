import type { HelpScreen } from '@/app/components/screen-assistant/screen-faqs'

/** The route carries only public screen keys. The frame-local binding lets the
 * signed-in child detect a stale parent; it does not grant access to an instance. */
export function EmbeddedRobotsApp({ screen, originScreen, owner, session }: {
  screen?: HelpScreen['key']; originScreen?: string; owner: { actorId: string; siteId: string }; session: string
}) {
  const query = new URLSearchParams({ instance: 'new', artifact: 'true', help: 'true' })
  if (screen) query.set('helpScreen', screen)
  if (originScreen) query.set('originScreen', originScreen)
  return <iframe title="Robots conversation" src={`/robots?${query}`} referrerPolicy="no-referrer" data-robots-help="true"
    data-robots-session={session} data-robots-actor={owner.actorId} data-robots-site={owner.siteId}
    loading="lazy" className="block h-full w-full border-0" />
}