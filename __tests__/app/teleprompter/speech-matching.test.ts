import { matchSpeech, speechWords } from '@/app/teleprompter/speech-matching'

it('matches spoken words without changing the offsets of the original script', () => {
  const script = '¡Hola, corazón!\n😊  ¿Cómo estás?'
  const words = speechWords(script)
  expect(words.map(word => script.slice(word.start, word.end))).toEqual(['Hola', 'corazón', 'Cómo', 'estás'])
  expect(matchSpeech(words, 0, 'HOLA CORAZON como estas')).toBe(4)
  expect(speechWords(' ... 👋 ')).toEqual([])
})

it('ignores fillers and can recover from a short omission with a matching phrase', () => {
  const words = speechWords('Hello and thanks for being here today as we start')
  expect(matchSpeech(words, 0, 'um hello')).toBe(1)
  expect(matchSpeech(words, 1, 'hello and thanks')).toBe(3)
  expect(matchSpeech(words, 3, 'here today as')).toBe(8)
})

it('does not jump to isolated future words, distant phrases, or unrelated speech', () => {
  const words = speechWords(`Hello everyone welcome back today ${'and '.repeat(15)} this is tomorrow`)
  expect(matchSpeech(words, 0, '')).toBe(0)
  expect(matchSpeech(words, 0, 'today')).toBe(0)
  expect(matchSpeech(words, 0, 'this is tomorrow')).toBe(0)
  expect(matchSpeech(words, 2, 'unrelated sound')).toBe(2)
})