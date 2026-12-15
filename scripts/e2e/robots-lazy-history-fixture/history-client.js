import { PostgrestClient } from '@supabase/postgrest-js'

// Keep the installed query builder and browser fetch (including abortSignal).
// Playwright fulfills every request in memory. No auth or live socket is needed.
const rest = new PostgrestClient(`${location.origin}/rest/v1`)
export const createClient = () => ({
  from: table => rest.from(table),
  channel: () => ({
    on(_event, filter) { this.filter = filter; return this },
    subscribe(notify) {
      window.robotsHistorySubscription = this.filter
      notify('SUBSCRIBED')
      return this
    },
  }),
  removeChannel() {},
})