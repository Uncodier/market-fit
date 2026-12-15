import { zodResolver } from "@hookform/resolvers/zod"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { BrandingSection } from "@/app/components/settings/BrandingSection"
import { adaptSiteToForm } from "@/app/components/settings/data-adapter"
import { siteFormSchema, type SiteFormValues } from "@/app/components/settings/form-schema"
import { mergeBrandingSettings } from "@/app/context/merge-branding-settings"
import type { Site, SiteSettings } from "@/app/context/site-types"

// Radix measures checkbox controls inside forms; jsdom has no layout observer.
const originalObserver = global.ResizeObserver
beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
afterAll(() => { global.ResizeObserver = originalObserver })

const stored: NonNullable<SiteSettings["branding"]> = {
  primary_color: "#445566", secondary_font: "Georgia", font_size_scale: "large",
  do_list: ["Be clear"], dont_list: ["Use jargon"], visual_references: { artwork: [] },
}

function Form({ branding = stored, save }: { branding?: SiteSettings["branding"]; save: (values: SiteFormValues) => void }) {
  const site = { id: "style-project", name: "Style project", url: "https://example.test", settings: { branding } } as Site
  const form = useForm<SiteFormValues>({ defaultValues: adaptSiteToForm(site), resolver: zodResolver(siteFormSchema) })
  return <FormProvider {...form}><form><BrandingSection active onSave={save} /></form></FormProvider>
}

function cardSave(id: string) {
  return within(document.getElementById(id)!).getByRole("button", { name: "Save" })
}

function addUsage(label: string) {
  fireEvent.click(screen.getByRole("button", { name: `Add custom usage for ${label}` }))
}

function input(label: string, index = 1) {
  return screen.getByRole("textbox", { name: `Usage ${index} for ${label}` })
}

function switchKind(label: string, index = 1) {
  return screen.getByRole("switch", { name: `Mark Usage ${index} for ${label} as Don't` })
}

it("starts each palette row with its swatch before the color name and editable hex", () => {
  render(<Form save={jest.fn()} />)
  const list = screen.getByRole("list", { name: "Brand colors" })
  expect(list).toHaveClass("flex-col")
  const rows = within(list).getAllByRole("listitem")
  expect(rows).toHaveLength(8)
  for (const row of rows) {
    expect(within(row).queryByRole("textbox")).not.toBeInTheDocument()
    const swatch = within(row).getByLabelText(/^Choose .* Color$/)
    const name = within(row).getByText(/ Color$/, { selector: "label" })
    const hex = within(row).getByRole("button", { name: /^Edit hex for/ })
    expect(swatch).toBeVisible()
    expect(hex).toBeVisible()
    expect(swatch.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(name.compareDocumentPosition(hex)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    const addUsage = within(row).getByRole("button", { name: /^Add custom usage for/ })
    expect(addUsage).toBeVisible()
    expect(addUsage.querySelector("svg")).toBeVisible()
    expect(within(row).queryByRole("button", { name: /^(Dos|Don'ts) for/ })).not.toBeInTheDocument()
  }
})

it("saves multiple rows directly from the card, even with a focused draft, and skips blanks and duplicates", async () => {
  const save = jest.fn<void, [SiteFormValues]>()
  const view = render(<Form save={save} />)
  addUsage("Primary Color")
  expect(input("Primary Color")).toHaveFocus()
  expect(cardSave("color-palette")).toBeDisabled()
  fireEvent.change(input("Primary Color"), { target: { value: "  Packaging seals  " } })
  expect(cardSave("color-palette")).toBeEnabled()
  addUsage("Primary Color")
  fireEvent.change(input("Primary Color", 2), { target: { value: "Packaging seals" } })
  addUsage("Primary Color")
  fireEvent.change(input("Primary Color", 3), { target: { value: "  " } })
  addUsage("Primary Color")
  fireEvent.click(switchKind("Primary Color", 4))
  fireEvent.change(input("Primary Color", 4), { target: { value: "Fine print" } })
  expect(input("Primary Color", 4)).toHaveFocus()
  const group = within(screen.getByRole("group", { name: "Usage rules for Primary Color" }))
  expect(group.queryByRole("button", { name: /add/i })).not.toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(cardSave("color-palette"))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  const branding = mergeBrandingSettings(stored, save.mock.calls[0][0].branding)
  expect(branding.usage_examples).toEqual({ primary_color: { dos: ["Packaging seals"], donts: ["Fine print"] } })
  expect(branding).toMatchObject(stored)
  view.unmount()
  render(<Form save={save} branding={branding} />)
  expect(input("Primary Color")).toHaveValue("Packaging seals")
  expect(input("Primary Color", 2)).toHaveValue("Fine print")
  expect(switchKind("Primary Color", 2)).toBeChecked()
})

it("edits, reclassifies and removes saved rules without losing sibling colors or font rules", async () => {
  const save = jest.fn<void, [SiteFormValues]>()
  render(<Form save={save} branding={{ ...stored, usage_examples: {
    accent_color: { dos: ["Logo outlines"], donts: ["Small print"] },
    primary_color: { dos: ["Primary buttons"], donts: [] },
    secondary_font: { dos: ["Body copy"], donts: [] },
  } }} />)
  expect(screen.queryByDisplayValue("Page backgrounds")).not.toBeInTheDocument()
  for (const label of ["Accent Color", "Secondary Font"]) {
    const field = input(label)
    const row = field.parentElement!
    const controls = Array.from(row.querySelectorAll<HTMLElement>("button, input")).filter(control => control.tabIndex >= 0)
    expect(controls).toEqual([switchKind(label), field, within(row).getByRole("button", { name: `Remove Usage 1 for ${label}` })])
  }
  fireEvent.change(input("Accent Color"), { target: { value: "Warning banners" } })
  fireEvent.click(switchKind("Accent Color"))
  expect(input("Accent Color")).toHaveValue("Warning banners")
  fireEvent.click(screen.getByRole("button", { name: "Remove Usage 2 for Accent Color" }))
  fireEvent.click(screen.getByRole("button", { name: "Remove Usage 1 for Secondary Font" }))
  addUsage("Primary Font")
  fireEvent.click(switchKind("Primary Font"))
  fireEvent.change(input("Primary Font"), { target: { value: "Footnotes on invoices" } })
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(cardSave("typography"))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(save.mock.calls[0][0].branding.usage_examples).toEqual({
    accent_color: { dos: [], donts: ["Warning banners"] },
    primary_color: { dos: ["Primary buttons"], donts: [] },
    primary_font: { dos: [], donts: ["Footnotes on invoices"] },
    secondary_font: { dos: [], donts: [] },
  })
})

it("keeps manual hex and the swatch in sync and blocks invalid edits from any branding save", async () => {
  const save = jest.fn()
  render(<Form save={save} />)
  const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit hex for Primary Color" }))
  edit()
  let hex = screen.getByRole("textbox", { name: "Primary Color" })
  const picker = screen.getByLabelText("Choose Primary Color")
  expect(hex).toHaveValue("#445566")
  expect(picker).toHaveValue("#445566")
  fireEvent.change(hex, { target: { value: "A8F" } })
  expect(picker).toHaveValue("#aa88ff")
  await act(async () => { fireEvent.blur(hex) })
  expect(screen.getByRole("button", { name: "Edit hex for Primary Color" })).toHaveTextContent("#aa88ff")
  edit()
  hex = screen.getByRole("textbox", { name: "Primary Color" })
  fireEvent.change(hex, { target: { value: "#12xy" } })
  await act(async () => { fireEvent.click(cardSave("typography")) })
  expect(hex).toHaveAttribute("aria-invalid", "true")
  expect(hex).toHaveAccessibleDescription(/Enter a hex color/)
  expect(save).not.toHaveBeenCalled()

  await act(async () => { fireEvent.change(picker, { target: { value: "#123456" } }) })
  expect(hex).toHaveValue("#123456")
  expect(hex).not.toHaveAttribute("aria-invalid", "true")
  fireEvent.click(cardSave("color-palette"))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(save.mock.calls[0][0].branding).toMatchObject({ primary_color: "#123456", secondary_color: "#666666" })
})
