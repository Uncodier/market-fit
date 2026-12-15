export type FaqEntry = readonly [task: string, instructions: string | readonly string[]]

export type ScreenFaq = { title: string; entries: readonly FaqEntry[] }

export function faq(title: string, ...entries: FaqEntry[]): ScreenFaq {
  return { title, entries }
}