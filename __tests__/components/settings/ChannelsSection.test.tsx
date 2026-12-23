import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { ChannelsSection } from "@/app/components/settings/ChannelsSection"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import { readLauncherMask } from "@/app/components/settings/launcher-mask"

jest.mock("@/app/components/settings/launcher-mask", () => ({
  ...jest.requireActual("@/app/components/settings/launcher-mask"),
  readLauncherMask: jest.fn(),
}))

let mockPlan: string | null = "commission"
jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => ({ currentSite: { id: "site-a", billing: mockPlan ? { plan: mockPlan } : null } }),
}))

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key === "common.save" ? "Save" : key === "common.saving" ? "Saving..." : key }),
}))

jest.mock("@/app/components/settings/SupportChannelsSection", () => ({
  SupportChannelsSection: () => null,
}))

const tracking = {
  track_visitors: false,
  track_actions: false,
  record_screen: false,
  show_cookie_consent: false,
  enable_chat: false,
  chat_accent_color: "#e0ff17",
  allow_anonymous_messages: false,
  chat_position: "bottom-right" as const,
  chat_title: "Chat with us",
  welcome_message: "Welcome",
  analytics_provider: "",
  analytics_id: "",
  tracking_code: "",
}

function TestForm({ onSave }: { onSave: jest.Mock }) {
  const form = useForm<SiteFormValues>({
    defaultValues: { tracking } as SiteFormValues,
  })

  return (
    <FormProvider {...form}>
      <input aria-label="Site name" {...form.register("name")} />
      <ChannelsSection active siteId="site-a" onSave={onSave} />
    </FormProvider>
  )
}

describe("ChannelsSection", () => {
  afterEach(() => {
    jest.restoreAllMocks()
    jest.mocked(readLauncherMask).mockReset()
    mockPlan = "commission"
  })

  it.each([null, "commission", "engine"])("gates launcher uploads on the current site plan (%s)", plan => {
    mockPlan = plan
    render(<TestForm onSave={jest.fn()} />)
    expect(screen.getByRole("switch", { name: "Enable Chat" })).not.toBeChecked()
    expect(screen.getByAltText("Makinari")).toBeInTheDocument()
    const input = document.querySelector('input[type="file"]')
    if (!plan || plan === "commission") {
      expect(input).toBeNull()
      expect(screen.getByRole("link", { name: "Upgrade plan" })).toHaveAttribute("href", "/billing")
      expect(screen.queryByRole("button", { name: "Upload icon" })).toBeNull()
      fireEvent.drop(screen.getByAltText("Makinari"), { dataTransfer: { files: [new File(["x"], "icon.png")] } })
      expect(readLauncherMask).not.toHaveBeenCalled()
      expect(screen.queryByRole("button", { name: "Choose chat icon" })).toBeNull()
    } else {
      expect(screen.queryByRole("link", { name: "Upgrade plan" })).toBeNull()
      expect(screen.getByRole("button", { name: "Upload icon" })).toBeEnabled()
      expect(input).toHaveAttribute("accept", expect.stringContaining("image/svg+xml"))
      expect(input).not.toBeVisible()
    }
  })

  it("keeps one clickable avatar in the channel header even while chat is off", () => {
    mockPlan = "engine"
    const onSave = jest.fn()
    render(<TestForm onSave={onSave} />)
    const input = screen.getByLabelText("Chat icon file")
    const open = jest.spyOn(input, "click")
    const preview = screen.getByRole("button", { name: "Choose chat icon" })
    const header = document.getElementById("website-channel")!.firstElementChild!
    expect(header).toContainElement(preview)
    expect(header).toContainElement(screen.getByRole("heading", { name: "Website Channel" }))
    expect(preview).toHaveAttribute("type", "button")
    fireEvent.click(screen.getByAltText("Makinari"))
    expect(open).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("switch", { name: "Enable Chat" }))
    expect(screen.getByRole("button", { name: "Choose chat icon" })).toBe(preview)
    fireEvent.click(screen.getByRole("button", { name: "Upload icon" }))
    expect(open).toHaveBeenCalledTimes(2)
    expect(onSave).not.toHaveBeenCalled()
  })

  it("accepts a single drop in the header and saves the normalized mask without enabling chat", async () => {
    mockPlan = "engine"
    const onSave = jest.fn().mockResolvedValue(true)
    const mask = `v1:${btoa("\xf0".repeat(2048))}`
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    jest.mocked(readLauncherMask).mockResolvedValueOnce(mask)
    render(<TestForm onSave={onSave} />)
    const icon = screen.getByAltText("Makinari")
    const file = new File(["icon"], "brand.svg", { type: "image/svg+xml" })
    fireEvent.drop(icon, { dataTransfer: { files: [file, file] } })
    expect(screen.getByRole("alert")).toHaveTextContent("Drop one")
    expect(readLauncherMask).not.toHaveBeenCalled()
    fireEvent.drop(icon, { dataTransfer: { files: [file] } })
    expect(await screen.findByRole("button", { name: "Replace icon" })).toBeEnabled()
    expect(readLauncherMask).toHaveBeenCalledWith(file)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      tracking: expect.objectContaining({ chat_launcher_mask: mask, enable_chat: false }),
    })))
  })

  it("keeps the previous icon on invalid replacement and allows restoring the default", async () => {
    mockPlan = "engine"
    const mask = `v1:${btoa("\xf0".repeat(2048))}`
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    jest.mocked(readLauncherMask).mockResolvedValueOnce(mask).mockRejectedValueOnce(new Error("Invalid image"))
    render(<TestForm onSave={jest.fn()} />)
    fireEvent.click(screen.getByRole("switch", { name: "Enable Chat" }))
    const input = screen.getByLabelText("Chat icon file")
    const choose = () => fireEvent.change(input, { target: { files: [new File(["icon"], "icon.png")] } })
    choose()
    expect(screen.getByRole("button", { name: "Preparing icon…" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled()
    expect(await screen.findByRole("button", { name: "Replace icon" })).toBeEnabled()
    const open = jest.spyOn(input, "click")
    fireEvent.click(screen.getByLabelText("Custom icon preview"))
    expect(open).toHaveBeenCalledTimes(1)
    choose()
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid image")
    expect(screen.getByLabelText("Custom icon preview")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Restore Makinari" }))
    expect(screen.getByAltText("Makinari")).toBeInTheDocument()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("enables the footer save only for outstanding website changes", () => {
    render(<TestForm onSave={jest.fn()} />)
    const save = screen.getByRole("button", { name: "Save" })
    expect(save.closest('[data-channel-footer="website"]')).not.toBeNull()
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText("Site name"), { target: { value: "Unrelated edit" } })
    expect(save).toBeDisabled()
    const toggle = screen.getByRole("switch", { name: "Track Visitors" })
    fireEvent.click(toggle)
    expect(save).toBeEnabled()
    fireEvent.click(toggle)
    expect(save).toBeDisabled()
  })

  it("keeps edits made during a pending save and permits retry after failure", async () => {
    let finish!: (ok: boolean) => void
    const onSave = jest.fn().mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve }))
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    render(<TestForm onSave={onSave} />)
    const toggle = screen.getByRole("switch", { name: "Track Visitors" })
    const save = screen.getByRole("button", { name: "Save" })
    fireEvent.click(toggle)
    fireEvent.click(save)
    expect(save).toBeDisabled()
    fireEvent.click(toggle)
    finish(true)
    await waitFor(() => expect(save).toBeEnabled())
    expect(toggle).not.toBeChecked()
    expect(onSave.mock.calls[0][0].tracking.track_visitors).toBe(true)
    fireEvent.click(save)
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    await waitFor(() => expect(save).toHaveTextContent("Save"))
    expect(save).toBeDisabled()
    expect(onSave).toHaveBeenCalledTimes(3)
  })

  it("uses the saved tracking values as the next dirty-state baseline", async () => {
    const onSave = jest.fn().mockResolvedValue(true)
    render(<TestForm onSave={onSave} />)

    const toggle = screen.getByRole("switch", { name: "Track Visitors" })
    const save = screen.getByRole("button", { name: "Save" })

    fireEvent.click(toggle)
    expect(save).toBeEnabled()

    fireEvent.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(save).toBeDisabled())

    fireEvent.click(toggle)
    expect(save).toBeEnabled()
  })

  it("saves cookie consent in Website Channel settings", async () => {
    const onSave = jest.fn().mockResolvedValue(true)
    render(<TestForm onSave={onSave} />)

    fireEvent.click(
      screen.getByRole("switch", { name: "Show Cookie Consent" }),
    )
    fireEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        tracking: expect.objectContaining({ show_cookie_consent: true }),
      }),
    ))
  })

  it("shows the remote-config Makinari snippet", () => {
    render(<TestForm onSave={jest.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Show Code" }))

    expect(screen.getByText(/window\.Makinari\.init/)).toBeInTheDocument()
    expect(screen.queryByText(/window\.MarketFit\.init/)).not.toBeInTheDocument()
  })
})
