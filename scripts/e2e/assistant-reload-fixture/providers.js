// Browser-only ports. No auth setup, Supabase SDK or remote service.
export const actor = location.search === '?other' ? 'other-actor' : 'fixture-actor'
export const site = { id: 'fixture-site' }
export const instance = { id: 'fixture-instance' }
export const useSite = () => ({ currentSite: site })
export const useToast = () => ({ toast: ({ title, description }) => {
  document.querySelector('#notice').textContent = `${title}: ${description}`
} })

export function createClient() {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: actor }, access_token: 'loopback-only' } } }) },
    from(table) {
      const query = { table }
      let signal
      return {
        select(columns) { query.select = columns; return this },
        eq(key, value) { query[key] = value; return this },
        abortSignal(value) { signal = value; return this },
        async maybeSingle() {
          signal.throwIfAborted()
          const data = await window.readFixtureRow(query)
          signal.throwIfAborted()
          return { data, error: null }
        },
      }
    },
  }
}