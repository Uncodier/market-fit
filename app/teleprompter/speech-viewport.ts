import type { ScriptWord } from './speech-matching'

function wordRect(script: HTMLElement, word: ScriptWord) {
  const text = script.firstChild
  if (text?.nodeType !== Node.TEXT_NODE || word.end > (text.textContent?.length ?? 0)) return null
  const range = document.createRange()
  range.setStart(text, word.start)
  range.setEnd(text, word.end)
  return range.getClientRects?.()[0] ?? null
}

export function centerScriptWord(viewport: HTMLDivElement, script: HTMLElement, word: ScriptWord) {
  const rect = wordRect(script, word)
  if (!rect) return
  const readingLine = viewport.getBoundingClientRect().top + viewport.clientHeight / 2
  viewport.scrollTop += rect.top + rect.height / 2 - readingLine
}

export function scriptCursorAtViewport(viewport: HTMLDivElement, script: HTMLElement, words: readonly ScriptWord[]) {
  if (!words.length || viewport.scrollTop <= 0) return 0
  const readingLine = viewport.getBoundingClientRect().top + viewport.clientHeight / 2
  let low = 0, high = words.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const rect = wordRect(script, words[mid])
    if (!rect) return 0
    if (rect.bottom < readingLine) low = mid + 1
    else high = mid
  }
  return Math.min(low, words.length - 1)
}