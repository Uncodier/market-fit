// Per-attempt limits, from the database scan out to the browser. Leave time for
// auth, location checks, Redis and delivery rather than racing identical timers.
export const SELECTOR_FILL_MS = 25_000
export const SELECTOR_RESPONSE_MS = 28_000
export const SITE_READ_ATTEMPT_MS = 30_000
// One generation includes session lookup, directory, settings and backoff. An
// attempt started late in that generation does not extend the deadline.
export const SITE_HYDRATION_TIMEOUT_MS = 2 * SITE_READ_ATTEMPT_MS + 5_000