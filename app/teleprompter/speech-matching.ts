export type ScriptWord = { value: string; start: number; end: number }

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null

export function speechWords(text: string): ScriptWord[] {
  const words: ScriptWord[] = []
  const add = (segment: string, index: number) => {
    const value = segment.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '')
    if (value) words.push({ value, start: index, end: index + segment.length })
  }
  if (segmenter) {
    for (const { segment, index, isWordLike } of segmenter.segment(text)) {
      if (isWordLike) add(segment, index)
    }
  } else {
    for (const match of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)) add(match[0], match.index!)
  }
  return words
}

const LOOKAHEAD = 12
const SKIP_ANCHOR = 3

export function matchSpeech(script: readonly ScriptWord[], cursor: number, transcript: string): number {
  const spoken = speechWords(transcript)
  for (let i = 0; i < spoken.length && cursor < script.length; i++) {
    if (script[cursor].value === spoken[i].value) {
      cursor++
      continue
    }
    // A single exact next word can advance, but skipping needs a nearby phrase.
    if (i + SKIP_ANCHOR > spoken.length) continue
    const limit = Math.min(cursor + LOOKAHEAD, script.length - SKIP_ANCHOR)
    for (let j = cursor + 1; j <= limit; j++) {
      if (spoken[i].value === script[j].value && spoken[i + 1].value === script[j + 1].value && spoken[i + 2].value === script[j + 2].value) {
        cursor = j + SKIP_ANCHOR
        i += SKIP_ANCHOR - 1
        break
      }
    }
  }
  return cursor
}