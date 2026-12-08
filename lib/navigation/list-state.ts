/** A filtered match proves the list exists; zero matches only prove it is empty for a complete list. */
export function emptyFromCount(count: number | null | undefined, unfiltered: boolean): boolean | undefined {
  if (count == null) return undefined
  if (count > 0) return false
  return count === 0 && unfiltered ? true : undefined
}