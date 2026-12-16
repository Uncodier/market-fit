// Foreground reads without a more specific transport budget. This is not a write policy.
export const INTERACTIVE_READ_TIMEOUT_MS = 60_000
export const DEFAULT_READ_RETRIES = 1 // Additional attempts, never concurrent with the first.