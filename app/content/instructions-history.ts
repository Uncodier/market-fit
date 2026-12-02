// Keep this separator in sync with the copywriter API's revision-history.ts.
const separator = "\n\n## AI revision history (managed)\n\n"

export function splitContentInstructions(value: string | null | undefined) {
  const source = value ?? ""
  const at = source.lastIndexOf(separator)
  const history = at < 0 ? "" : source.slice(at + separator.length)
  return history.startsWith("### Original version\n    ")
    ? { notes: source.slice(0, at), history, suffix: source.slice(at) }
    : { notes: source, history: "", suffix: "" }
}