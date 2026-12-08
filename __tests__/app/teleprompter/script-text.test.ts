import { scriptText } from "@/app/teleprompter/script-text"

it("counts the displayed script without merging adjacent paragraphs or separating inline markup", () => {
  expect(scriptText('<p>Read <strong>thi</strong>s</p><p>next<br>line &amp; finish.</p>')).toEqual({
    plainText: 'Read this\nnext\nline & finish.', wordCount: 6,
  })
  expect(scriptText('<p> </p><br>')).toEqual({ plainText: '', wordCount: 0 })
})