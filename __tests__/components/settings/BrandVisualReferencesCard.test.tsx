import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { BrandVisualReferencesCard } from "@/app/components/settings/BrandVisualReferencesCard"
import {
  brandReferenceUrl, uploadBrandReference, type BrandVisualReferences,
} from "@/app/components/settings/brand-visual-references"

jest.unmock("next/image")
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: jest.fn() }))
jest.mock("@/app/components/settings/brand-visual-references", () => ({
  ...jest.requireActual("@/app/components/settings/brand-visual-references"),
  brandReferenceUrl: jest.fn(),
  uploadBrandReference: jest.fn(),
}))

const siteId = "11111111-1111-4111-8111-111111111111"
const upload = jest.mocked(uploadBrandReference)
const preview = jest.mocked(brandReferenceUrl)
const saveButton = () => screen.getByRole("button", { name: "Save visual references" })
const addArtwork = () => screen.getByRole("button", { name: "Add artwork" })
const publicUrl = (site: string, name: string) => `https://storage.example.test/${site}/${name}`

function setup(value: BrandVisualReferences = {}, site = siteId) {
  const onSave = jest.fn<Promise<void>, [BrandVisualReferences]>().mockResolvedValue(undefined)
  const view = render(<BrandVisualReferencesCard key={site} siteId={site} value={value} onSave={onSave} />)
  return { ...view, onSave }
}

function choose(label: string, name = "photo.png", type = "image/png", size = 1) {
  const file = new File([new Uint8Array(size)], name, { type })
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
  return file
}

function drop(label: string, ...files: File[]) {
  const zone = screen.getByLabelText(label).closest("label")!
  return fireEvent.drop(zone, { dataTransfer: { files, types: ["Files"] } })
}

function pending<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  jest.mocked(useOptionalPermissions).mockReturnValue(null)
  preview.mockReset().mockImplementation(publicUrl)
  upload.mockReset().mockImplementation(async (_site, file) => `stored-${file.name}`)
})

it("explains public uploads, displays site-scoped previews and starts with nothing to save", () => {
  preview.mockImplementation((site, name) => name === "unknown.png" ? undefined : publicUrl(site, name))
  setup({ logo: "logo.png", icon: "unknown.png" })
  const heading = screen.getByRole("heading", { name: "Brand visual references" })
  expect(document.getElementById("brand-visual-references")).toContainElement(heading)
  expect(screen.getByText(/public to anyone with the link/)).toHaveTextContent(/share these references with your agent/)
  expect(addArtwork()).toHaveAccessibleDescription(/PNG, JPEG, or WebP.*4 MiB per file/i)
  expect(screen.getByRole("img", { name: "logo preview" })).toHaveAttribute("src", publicUrl(siteId, "logo.png"))
  expect(screen.queryByRole("img", { name: "icon preview" })).not.toBeInTheDocument()
  expect(screen.getByText("Preview unavailable.")).toBeVisible()
  expect(saveButton()).toBeDisabled()
})

it("locks edits and saves during upload and persistence, then confirms one explicit save of filenames only", async () => {
  const uploading = pending<string>()
  const saving = pending<void>()
  upload.mockReturnValueOnce(uploading.promise)
  const { onSave } = setup({ logo: "old.png", icon: "old.ico" })
  onSave.mockReturnValueOnce(saving.promise)
  fireEvent.click(screen.getByRole("button", { name: "Remove icon" }))
  const file = choose("Replace logo")
  expect(upload).toHaveBeenCalledWith(siteId, file, "logo")
  expect(screen.getByRole("status")).toHaveTextContent("Uploading")
  expect(addArtwork()).toBeDisabled()
  expect(screen.getByRole("button", { name: "Remove logo" })).toBeDisabled()
  expect(saveButton()).toBeDisabled()
  choose("Artwork file")
  fireEvent.click(saveButton())
  expect(upload).toHaveBeenCalledTimes(1)
  expect(onSave).not.toHaveBeenCalled()

  await act(async () => uploading.resolve("new-logo.png"))
  expect(screen.getByRole("img", { name: "logo preview" })).toHaveAttribute("src", publicUrl(siteId, "new-logo.png"))
  expect(onSave).not.toHaveBeenCalled()
  act(() => { saveButton().click(); saveButton().click() })
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toStrictEqual({ logo: "new-logo.png" })
  expect(screen.getByRole("button", { name: /saving/i })).toBeDisabled()
  expect(screen.getByLabelText("Replace logo")).toBeDisabled()
  expect(screen.getByRole("button", { name: "Remove logo" })).toBeDisabled()
  expect(screen.getByRole("status")).not.toHaveTextContent(/saved/i)
  await act(async () => saving.resolve())
  expect(screen.getByRole("status")).toHaveTextContent("Visual references saved.")
  expect(saveButton()).toBeDisabled()
  fireEvent.click(saveButton())
  expect(onSave).toHaveBeenCalledTimes(1)
})

it("caps artwork at four, allows replacement at capacity, and preserves order after removal and addition", async () => {
  const { onSave } = setup({ artwork: ["one.png", "two.png", "three.png"] })
  const heading = screen.getByRole("heading", { name: "Artwork (3 of 4)" })
  expect(heading.parentElement).toContainElement(addArtwork())
  const picker = screen.getByLabelText("Artwork file")
  expect(picker).not.toBeVisible()
  const open = jest.spyOn(picker, "click")
  fireEvent.click(addArtwork())
  expect(open).toHaveBeenCalledTimes(1)
  const added = choose("Artwork file", "four.webp", "image/webp")
  expect(upload).toHaveBeenCalledWith(siteId, added, "artwork")
  await screen.findByRole("heading", { name: "Artwork (4 of 4)" })
  expect(addArtwork()).toBeDisabled()
  choose("Replace artwork 2", "new.jpg", "image/jpeg")
  await waitFor(() => expect(screen.getByRole("img", { name: "artwork 2 preview" }))
    .toHaveAttribute("src", publicUrl(siteId, "stored-new.jpg")))
  fireEvent.click(screen.getByRole("button", { name: "Remove artwork 1" }))
  expect(addArtwork()).toBeEnabled()
  choose("Artwork file", "last.png")
  await screen.findByRole("heading", { name: "Artwork (4 of 4)" })
  fireEvent.click(saveButton())
  expect(onSave).toHaveBeenCalledWith({ artwork: ["stored-new.jpg", "three.png", "stored-four.webp", "stored-last.png"] })
  await screen.findByText("Visual references saved.")
})

it("blocks unsupported and oversized files before upload, accepting .ico at the size limit only for icons", async () => {
  setup()
  choose("Add logo", "bad.svg", "image/svg+xml")
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a PNG, JPEG, or WebP file.")
  choose("Artwork file", "favicon.ico", "image/x-icon")
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a PNG, JPEG, or WebP file.")
  choose("Add icon", "large.png", "image/png", 4 * 1024 * 1024 + 1)
  expect(screen.getByRole("alert")).toHaveTextContent("4 MiB or smaller")
  expect(upload).not.toHaveBeenCalled()
  expect(saveButton()).toBeDisabled()
  const icon = choose("Add icon", "favicon.ico", "image/x-icon", 4 * 1024 * 1024)
  await screen.findByRole("img", { name: "icon preview" })
  expect(upload).toHaveBeenCalledWith(siteId, icon, "icon")
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("accepts drops on both tile surfaces, shows drag feedback and replaces an existing icon", async () => {
  const { onSave } = setup({ icon: "old.webp" })
  const logo = new File(["logo"], "mark.png", { type: "image/png" })
  const icon = new File(["icon"], "mark.ico", { type: "image/x-icon" })
  const zone = screen.getByLabelText("Add logo").closest("label")!
  fireEvent.dragOver(zone, { dataTransfer: { types: ["Files"] } })
  expect(screen.getByText("Drop to upload")).toBeVisible()
  expect(drop("Add logo", logo)).toBe(false) // Do not let the browser navigate to the file.
  await screen.findByLabelText("Replace logo")
  expect(screen.queryByText("Drop to upload")).not.toBeInTheDocument()
  drop("Replace icon", icon)
  await waitFor(() => expect(screen.getByRole("img", { name: "icon preview" })).toHaveAttribute("src", publicUrl(siteId, "stored-mark.ico")))
  expect(upload.mock.calls).toEqual([[siteId, logo, "logo"], [siteId, icon, "icon"]])
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(saveButton())
  await screen.findByText("Visual references saved.")
  expect(onSave).toHaveBeenCalledWith({ logo: "stored-mark.png", icon: "stored-mark.ico" })
})

it("rejects multiple or invalid dropped files without replacing the current image", () => {
  setup({ logo: "old.webp" })
  const file = new File(["icon"], "mark.ico", { type: "image/x-icon" })
  drop("Replace logo", file, file)
  expect(screen.getByRole("alert")).toHaveTextContent("Drop one logo file at a time.")
  drop("Replace logo", file)
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a PNG, JPEG, or WebP file.")
  expect(upload).not.toHaveBeenCalled()
  expect(screen.getByRole("img", { name: "logo preview" })).toHaveAttribute("src", publicUrl(siteId, "old.webp"))
})

it("retains the previous reference after an upload error and retries a failed save without re-uploading", async () => {
  const { onSave } = setup({ logo: "old.png" })
  upload.mockRejectedValueOnce(new Error("unavailable"))
  choose("Replace logo")
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not upload logo")
  expect(screen.getByRole("img", { name: "logo preview" })).toHaveAttribute("src", publicUrl(siteId, "old.png"))
  expect(saveButton()).toBeDisabled()
  choose("Replace logo")
  await waitFor(() => expect(saveButton()).toBeEnabled())
  onSave.mockRejectedValueOnce(new Error("offline"))
  fireEvent.click(saveButton())
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save visual references")
  expect(screen.getByRole("img", { name: "logo preview" })).toHaveAttribute("src", publicUrl(siteId, "stored-photo.png"))
  fireEvent.click(saveButton())
  await screen.findByText("Visual references saved.")
  expect(onSave.mock.calls).toEqual([[{ logo: "stored-photo.png" }], [{ logo: "stored-photo.png" }]])
  expect(upload).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("never publishes files from a demo site, even if a file change event fires", () => {
  setup({ artwork: ["existing.png"] }, "demo-preview")
  expect(screen.getByText("Uploads are disabled on demo sites.")).toBeVisible()
  expect(addArtwork()).toBeDisabled()
  for (const label of ["Add logo", "Add icon", "Replace artwork 1", "Artwork file"]) {
    expect(screen.getByLabelText(label)).toBeDisabled()
    choose(label)
  }
  drop("Add icon", new File(["icon"], "mark.png", { type: "image/png" }))
  expect(upload).not.toHaveBeenCalled()
  expect(saveButton()).toBeDisabled()
})

it("leaves previews visible but prevents uploads and edits for a view-only member", () => {
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId, capabilities: null, can: () => false, isViewOnly: true })
  setup({ logo: "old.png" })
  expect(screen.getByRole("img", { name: "logo preview" })).toBeVisible()
  expect(screen.getByLabelText("Replace logo")).toBeDisabled()
  expect(screen.getByRole("button", { name: "Remove logo" })).toBeDisabled()
  choose("Replace logo")
  expect(upload).not.toHaveBeenCalled()
  expect(saveButton()).toBeDisabled()
})

it("isolates a keyed site change from a late completion on the previous site", async () => {
  const uploading = pending<string>()
  upload.mockReturnValueOnce(uploading.promise)
  const { onSave, rerender } = setup()
  choose("Artwork file")
  rerender(<BrandVisualReferencesCard key="another-site" siteId="another-site" value={{ icon: "another.ico" }} onSave={onSave} />)
  expect(addArtwork()).toBeEnabled()
  await act(async () => uploading.resolve("previous.png"))
  expect(screen.queryByRole("img", { name: /artwork/ })).not.toBeInTheDocument()
  expect(screen.getByRole("img", { name: "icon preview" })).toHaveAttribute("src", publicUrl("another-site", "another.ico"))
  expect(onSave).not.toHaveBeenCalled()
  expect(saveButton()).toBeDisabled()
})