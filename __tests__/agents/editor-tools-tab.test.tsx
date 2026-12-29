import "@testing-library/jest-dom"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { EditorToolsTab } from "@/app/agents/[id]/editor-tools-tab"
import { Tabs } from "@/app/components/ui/tabs"
import { apiClient } from "@/app/services/api-client-service"

jest.mock("@/app/services/api-client-service", () => ({ apiClient: { get: jest.fn(), patch: jest.fn() } }))
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

const orders = { name: "orders", label: "Orders", category: "Sales", description: "Manage purchases",
  actions: ["order.find", "order.update"], active: true, memberOnly: false }
const leads = { name: "lead_manager", label: "Leads", category: "Sales", description: "Find prospects",
  actions: ["lead.lookup"], active: false, memberOnly: true }
const files = { name: "files", label: "Files", category: "Workspace", description: "Manage files",
  actions: [], active: true, memberOnly: false }
const catalog = [orders, leads, files]
const reply = (tools: typeof catalog) => ({ success: true, data: { success: true, tools } })
const get = jest.mocked(apiClient.get)
const patch = jest.mocked(apiClient.patch)
const endpoint = "/api/agents/agent/tools?site_id=site"
const button = (name: string) => screen.getByRole("button", { name })
const toggle = (label: string) => screen.getByRole("switch", { name: `Toggle ${label}` })
const filter = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } })
const panel = (search = "", siteId = "site") => <Tabs value="tools" key={siteId}>
  <EditorToolsTab agentId="agent" siteId={siteId} open search={search} />
</Tabs>

beforeEach(() => {
  jest.clearAllMocks()
  get.mockReset().mockResolvedValue(reply(catalog))
  patch.mockReset()
})

it("shows scopes and actions, searches the catalog and limits bulk edits to matching tools", async () => {
  const view = render(panel())
  expect(await screen.findByText("2 active · 1 inactive")).toBeVisible()
  expect(screen.getByText("Private workspace chats only")).toBeVisible()
  expect(screen.getByText(/depends on the channel/)).toBeVisible()
  expect(screen.queryByText(/default/i)).not.toBeInTheDocument()
  expect(button("Save Tools")).toBeDisabled()
  fireEvent.click(screen.getByText("Actions (2)"))
  expect(screen.getByText("order.update")).toBeVisible()
  filter("Tool category", "Sales")
  expect(screen.getAllByRole("switch")).toHaveLength(2)
  fireEvent.click(button("Disable shown"))
  expect(toggle("Orders")).not.toBeChecked()
  expect(screen.getByText("1 active · 2 inactive")).toBeVisible()
  view.rerender(panel("  LEAD.LOOKUP "))
  expect(screen.getAllByRole("switch")).toHaveLength(1)
  fireEvent.click(button("Enable shown"))
  expect(toggle("Leads")).toBeChecked()
  filter("Tool status", "inactive")
  expect(screen.getByText("No tools match your filters.")).toBeVisible()
  view.rerender(panel("purchases"))
  expect(toggle("Orders")).not.toBeChecked()
  patch.mockResolvedValueOnce(reply([{ ...orders, active: false }, { ...leads, active: true }, files]))
  fireEvent.click(button("Save Tools"))
  await waitFor(() => expect(toast.success).toHaveBeenCalled())
  expect(patch).toHaveBeenCalledWith(endpoint, { changes: [
    { name: "orders", active: false }, { name: "lead_manager", active: true },
  ] }, { includeAuth: true })
})

it("can turn everything off, excludes reverted changes, locks while saving and adopts the returned catalog", async () => {
  let finish!: (result: ReturnType<typeof reply>) => void
  patch.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  render(panel())
  fireEvent.click(await screen.findByRole("button", { name: "Enable all" }))
  fireEvent.click(button("Disable all"))
  expect(screen.getByText("0 active · 3 inactive")).toBeVisible()
  fireEvent.click(button("Save Tools"))
  expect(button("Saving...")).toBeDisabled()
  expect(button("Enable all")).toBeDisabled()
  expect(toggle("Files")).toBeDisabled()
  expect(patch).toHaveBeenCalledWith(endpoint, { changes: [
    { name: "orders", active: false }, { name: "files", active: false },
  ] }, { includeAuth: true })
  await act(async () => finish(reply([{ ...files, active: false }, leads])))
  expect(screen.getByText("0 active · 2 inactive")).toBeVisible()
  expect(button("Save Tools")).toBeDisabled()
  fireEvent.click(toggle("Files"))
  fireEvent.click(toggle("Files"))
  expect(button("Save Tools")).toBeDisabled()
})

it("distinguishes loading, errors and an empty catalog without synthesizing assignments", async () => {
  get.mockResolvedValueOnce({ success: false, error: { message: "Denied" } }).mockResolvedValueOnce(reply([]))
  render(panel())
  expect(screen.getByRole("status")).toHaveTextContent("Loading tools")
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load tools")
  fireEvent.click(button("Retry"))
  expect(await screen.findByText("No tools available for this agent.")).toBeVisible()
  expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  expect(patch).not.toHaveBeenCalled()
})

it("keeps edits for retry after an unsuccessful save and ignores late results from a retired site", async () => {
  let finish!: (result: ReturnType<typeof reply>) => void
  patch.mockResolvedValueOnce({ success: false }).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const view = render(panel())
  fireEvent.click(await screen.findByRole("switch", { name: "Toggle Leads" }))
  fireEvent.click(button("Save Tools"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save tools")
  expect(toggle("Leads")).toBeChecked()
  fireEvent.click(button("Save Tools"))
  expect(patch.mock.calls[1]).toEqual(patch.mock.calls[0])
  view.rerender(panel("", "other"))
  expect(await screen.findByRole("switch", { name: "Toggle Leads" })).not.toBeChecked()
  expect(get).toHaveBeenLastCalledWith("/api/agents/agent/tools?site_id=other", expect.anything())
  await act(async () => finish(reply([])))
  expect(toggle("Leads")).not.toBeChecked()
  expect(toast.success).not.toHaveBeenCalled()
})