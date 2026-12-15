import type { HelpScreen } from '@/app/components/screen-assistant/screen-faqs'

/** Mount the existing Robots route, including its real instance, stream and history controllers.
 * Only a public guide key crosses this boundary, never the host URL or a selection. */
export function EmbeddedRobotsApp({ screen }: { screen?: HelpScreen['key'] }) {
  const query = new URLSearchParams({ instance: 'new', artifact: 'true', help: 'true' })
  if (screen) query.set('helpScreen', screen)
  return <iframe title="Robots conversation" src={`/robots?${query}`} referrerPolicy="no-referrer"
    loading="lazy" className="block h-full w-full border-0" />
}