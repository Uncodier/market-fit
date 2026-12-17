import { tableFilePreview, tableTextPreview } from "@/app/records/lib/table-media-preview"

const host = "https://media.example.com"

it.each([
  ["photo.JPEG", "image"], ["sheet.csv", "sheet"], ["clip.mov", "video"], ["voice.m4a", "audio"],
  ["pack.zip", "archive"], ["draft.docx", "document"], ["unknown.bin", "file"],
])("classifies %s from the path without inspecting its content", (name, kind) => {
  const src = `${host}/files/${name}?sig=private#fragment.png`
  expect(tableFilePreview(src)).toEqual({ src, kind, name })
})

it("supports explicit CDN formats and decoded filenames but not image extensions in arbitrary queries", () => {
  expect(tableFilePreview(`${host}/photo?fm=webp`)?.kind).toBe("image")
  expect(tableFilePreview(`${host}/hello%20world.PDF?redirect=cat.png`)?.name).toBe("hello world.PDF")
  expect(tableFilePreview(`${host}/download?redirect=cat.png`)?.kind).toBe("file")
})

it.each(["/api/images/prompt", "/images/../api/private.png", "//example.com/cat.png", "data:image/png;base64,AAAA", "blob:https://example.com/id",
  "http://example.com/file.png", "https://user:pass@example.com/file.png", "https://localhost/cat.png", "https://127.0.0.1/cat.png",
  "https://assets.example.com:8443/cat.png", "https://example.com/%GG.jpg", "javascript:alert(1)", "not a URL"])(
  "leaves unsupported value %s inert", src => {
    expect(tableFilePreview(src)).toBeNull()
    expect(tableTextPreview(`![media](${src})`).images).toEqual([])
  },
)

it("does not interpret a path inside an unsupported bare URI as a local image", () => {
  expect(tableTextPreview("Skip file:///images/cat.png and http://example.com/images/cat.png").images).toEqual([])
})

it("reads editor Markdown, HTML src and bare image URLs, preserving order, prose and signed query parameters", () => {
  const first = `${host}/dynamic?id=12`
  const second = `${host}/two.png?sig=1&v=2`
  const result = tableTextPreview(`![Overview](${first}) <img data-src="${host}/wrong" src='${second.replace("&", "&amp;")}'> and /images/a.webp. ![](${first})`)
  expect(result.images).toEqual([first, second, "/images/a.webp"])
  expect(result.extra).toBe(false)
  expect(result.label).toMatch(/Overview.*and \./)
  expect(result.label).not.toContain("src=")
})

it("caps the scan and unique avatars without mistaking an incomplete URL for an image", () => {
  const many = Array.from({ length: 20 }, (_, i) => `${host}/${i}.png`).join(" ")
  expect(tableTextPreview(many)).toEqual({ images: [0, 1, 2].map(i => `${host}/${i}.png`), extra: true, label: "Images" })
  const prefix = `${host}/truncated.png`
  const large = " ".repeat(16_384 - prefix.length) + prefix + "and-more"
  expect(tableTextPreview(large).images).toEqual([])
  expect(tableTextPreview("x".repeat(100_000) + many).label.length).toBeLessThan(250)
})