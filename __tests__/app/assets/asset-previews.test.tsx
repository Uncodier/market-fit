import "@testing-library/jest-dom"
import { fireEvent, render, screen } from "@testing-library/react"
import { AssetCard } from "@/app/assets/components/AssetCard"
import { AssetsTable } from "@/app/assets/components/AssetsTable"
import type { AssetWithThumbnail } from "@/app/assets/components/asset-utils"

jest.mock("@/app/assets/actions", () => ({ deleteAsset: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => undefined }) }))
jest.unmock("next/image")

const source = "https://assets.invalid/cover.png"
const privateKey = "canvas-sources/site/asset/private-object"
const locator = "https://names.invalid/private-label?token=not-a-title"
const base: AssetWithThumbnail = { id: "asset", name: locator, description: null, file_path: source,
  file_type: "image/png", file_size: 100, metadata: null, is_public: true, site_id: "site", user_id: "actor",
  created_at: "2026-12-15T00:00:00Z", updated_at: "2026-12-15T00:00:00Z", tags: [] }

beforeEach(() => jest.mocked(fetch).mockClear())

describe.each(["card", "table"])("%s preview", view => {
  const item = (changes: Partial<AssetWithThumbnail>) => {
    const asset = { ...base, ...changes }
    return view === "card" ? <AssetCard asset={asset} onAsk={jest.fn()} onDelete={jest.fn()} />
      : <AssetsTable assets={[asset]} onAsk={jest.fn()} onDelete={jest.fn()} />
  }

  it.each([
    ["image/avif", "Image", "image"], ["image/svg+xml", "SVG", "svg"], ["video/quicktime", "Video", "video"],
    ["audio/flac", "Audio", "audio"], ["font/ttf", "Font", "font"], ["application/zip", "File", "file"],
    ["text/plain", "File", "file"], ["application/pdf", "File", "file"],
  ])("uses local artwork and safe labels for private %s objects", (file_type, label, kind) => {
    const { container } = render(item({ file_type, file_path: privateKey, is_public: false, thumbnailUrl: source }))
    expect(container.querySelector(`[data-kind="${kind}"]`)).toBeInTheDocument()
    expect(container.querySelector("img,video,iframe")).toBeNull()
    expect(screen.getByText(label, { exact: true })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: `Ask Robots about ${label}` })).toBeEnabled()
    expect(screen.getByRole("button", { name: `Open ${label}` })).toBeDisabled()
    expect(screen.getByRole("button", { name: `Download ${label}` })).toBeDisabled()
    expect(container.innerHTML).not.toContain("private-label")
    expect(container.innerHTML).not.toContain(privateKey)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("renders a good still, recovers from a broken one, and retries a changed source", () => {
    const { container, rerender } = render(item({}))
    const image = screen.getByRole("img", { name: "Image" })
    expect(image).toHaveAttribute("src", source)
    expect(container.innerHTML).not.toContain("private-label")
    fireEvent.error(image)
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector('[data-kind="image"]')).toBeInTheDocument()
    const nextSrc = "https://assets.invalid/replacement.png"
    rerender(item({ file_path: nextSrc, name: "Cover art" }))
    expect(screen.getByRole("img", { name: "Cover art" })).toHaveAttribute("src", nextSrc)
  })

  it("tries a real video cover, then its first frame, then local video artwork", () => {
    const file_path = "https://assets.invalid/summer.mp4"
    const { container } = render(item({ file_type: "video/mp4", file_path, thumbnailUrl: source }))
    expect(screen.getByRole("img", { name: "Video" })).toHaveAttribute("src", source)
    fireEvent.error(screen.getByRole("img"))
    const video = container.querySelector("video")!
    expect(video).toHaveAttribute("src", `${file_path}#t=0.001`)
    fireEvent.error(video)
    expect(container.querySelector("img,video")).toBeNull()
    expect(container.querySelector('[data-kind="video"]')).toBeInTheDocument()
  })

  it("uses local artwork rather than attempting a missing URL or loading unsupported bytes as text", () => {
    const { container, rerender } = render(item({ file_path: "" }))
    expect(container.querySelector("img,video,iframe")).toBeNull()
    rerender(item({ file_type: "audio/aac", name: "README.txt" }))
    expect(container.querySelector('[data-kind="audio"]')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})

it("keeps PDF previews; only public PDFs can use the existing external viewer fallback", () => {
  const file_path = "https://assets.invalid/file.pdf"
  const pdf = { ...base, name: "Brochure.pdf", file_path, file_type: "application/pdf" }
  const { container, rerender } = render(<AssetCard asset={{ ...pdf, thumbnailUrl: source }} onDelete={jest.fn()} />)
  expect(screen.getByTitle(pdf.name)).toHaveAttribute("src", expect.stringContaining(file_path))
  fireEvent.error(screen.getByTitle(pdf.name))
  expect(screen.getByTitle(pdf.name)).toHaveAttribute("src", expect.stringContaining("https://docs.google.com/gview?"))
  fireEvent.error(screen.getByTitle(pdf.name))
  expect(screen.getByRole("img", { name: pdf.name })).toHaveAttribute("src", source)
  fireEvent.error(screen.getByRole("img", { name: pdf.name }))
  expect(container.querySelector('[data-kind="file"]')).toHaveTextContent("PDF")
  rerender(<AssetCard asset={{ ...pdf, is_public: false }} onDelete={jest.fn()} />)
  expect(screen.getByTitle(pdf.name)).toHaveAttribute("src", expect.stringContaining(file_path))
  fireEvent.error(screen.getByTitle(pdf.name))
  expect(container.querySelector("iframe")).toBeNull()
  expect(container.querySelector('[data-kind="file"]')).toBeInTheDocument()
})