import "@testing-library/jest-dom"
import { useState } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { EditorToolsTab } from "@/app/agents/[id]/editor-tools-tab"
import type { AgentTool } from "@/app/agents/[id]/use-agent-tools"
import { Tabs } from "@/app/components/ui/tabs"
import { apiClient } from "@/app/services/api-client-service"

jest.mock("@/app/services/api-client-service", () => ({ apiClient: { get: jest.fn(), patch: jest.fn() } }))

const orders = { name: "orders", label: "Orders", category: "Sales", description: "Manage purchases",
  actions: ["order.find", "order.update"], active: true, memberOnly: false }
const leads = { name: "lead_manager", label: "Leads", category: "Sales", description: "Find prospects",
  actions: ["lead.lookup"], active: false, memberOnly: true }
const files = { name: "files", label: "Files", category: "Workspace", description: "Manage files",
  actions: [], active: true, memberOnly: false }
const catalog = [orders, leads, files]
const reply = (tools: AgentTool[]) => ({ success: true, data: { success: true, tools } })
const get = jest.mocked(apiClient.get)
const patch = jest.mocked(apiClient.patch)
const endpoint = "/api/agents/agent/tools?site_id=site"
const toggle = (label: string) => screen.getByRole("switch", { name: `Toggle ${label}` })
const card = (label: string) => within(screen.getByRole("article", { name: label }))

function Panel({ siteId = "site" }: { siteId?: string }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  return <Tabs value="tools">
    <header><div ref={setTarget} /></header>
    <EditorToolsTab key={siteId} agentId="agent" siteId={siteId} open searchTarget={target} />
  </Tabs>
}

function search(value: string) {
  const toolbar = within(screen.getByRole("banner")).getByRole("search", { name: "Search tools" })
  const button = within(toolbar).queryByRole("button", { name: "Search tools" })
  if (button) fireEvent.click(button)
  fireEvent.change(within(toolbar).getByRole("textbox", { name: "Search tools" }), {target: {value}})
}

beforeEach(() => {
  get.mockReset().mockResolvedValue(reply(catalog))
  patch.mockReset()
})

it("renders a card per tool and saves an assignment beyond the initial slice directly from the toolbar results", async () => {
  const larger = Array.from({length: 81}, (_,i) => ({...files, active:false, name:`tool_${i}`, label:`Tool ${i}`}))
  const extra = {...leads, name:"tasks", label:"Tasks", adminOnly:true}
  get.mockResolvedValueOnce(reply([...larger,extra]))
  render(<Panel />)
  expect(await screen.findByText("82 tools · 0 active")).toBeVisible()
  expect(screen.getAllByRole("article")).toHaveLength(82)
  expect(screen.getAllByRole("switch")).toHaveLength(82)
  search("tasks")
  expect(screen.getByText("1 of 82 tools · 0 active")).toBeVisible()
  expect(card("Tasks").getByText(/Admin required/)).toBeVisible()
  patch.mockResolvedValueOnce(reply([...larger,{...extra,active:true}]))
  fireEvent.click(toggle("Tasks"))
  await waitFor(() => expect(toggle("Tasks")).toBeEnabled())
  expect(patch).toHaveBeenCalledWith(endpoint,{changes:[{name:"tasks",active:true}]},expect.objectContaining({includeAuth:true}))
  expect(toggle("Tasks")).toBeChecked()
  expect(screen.queryByRole("button", {name: "Save Tools"})).not.toBeInTheDocument()
})

it("matches the Skills card layout, filters the index and expands one explanation at a time", async () => {
  render(<Panel />)
  await screen.findByText("3 tools · 2 active")
  expect(card("Orders").getByText("Manage purchases")).toBeVisible()
  expect(card("Leads").getByText("Private workspace chats only")).toBeVisible()
  const details = card("Orders").getByRole("button", {name:"View details"})
  expect(details.parentElement).toContainElement(toggle("Orders"))
  fireEvent.click(details)
  expect(card("Orders").getByText(/order.update/)).toBeVisible()
  fireEvent.click(card("Leads").getByRole("button", {name:"View details"}))
  expect(card("Orders").queryByText(/order.update/)).not.toBeInTheDocument()
  search("  LEAD.LOOKUP ")
  expect(screen.getAllByRole("article")).toHaveLength(1)
  const nav = within(screen.getByRole("navigation",{name:"On this page"}))
  expect(nav.getByRole("button",{name:"Leads"})).toBeInTheDocument()
  expect(nav.queryByRole("button",{name:"Files"})).not.toBeInTheDocument()
  search("Workspace")
  expect(toggle("Files")).toBeChecked()
  search("purchases")
  expect(toggle("Orders")).toBeChecked()
  expect(patch).not.toHaveBeenCalled()
})

it("locks only the pending card and ignores stale sibling states in out-of-order responses", async () => {
  let finish!: (result: ReturnType<typeof reply>) => void
  patch.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce(reply([{...orders,active:false},leads,{...files,active:false}]))
  render(<Panel />)
  fireEvent.click(await screen.findByRole("switch", {name:"Toggle Orders"}))
  expect(toggle("Orders")).toBeDisabled()
  expect(toggle("Orders")).not.toBeChecked()
  expect(toggle("Files")).toBeEnabled()
  fireEvent.click(toggle("Files"))
  await waitFor(() => expect(toggle("Files")).toBeEnabled())
  expect(patch.mock.calls.map(call => call[1])).toEqual([
    {changes:[{name:"orders",active:false}]}, {changes:[{name:"files",active:false}]},
  ])
  await act(async () => finish(reply([{...orders,active:false},leads,files])))
  expect(screen.getByText("3 tools · 0 active")).toBeVisible()
  expect(toggle("Files")).not.toBeChecked()
  expect(toggle("Orders")).toBeEnabled()
})

it("distinguishes loading, errors and an empty catalog", async () => {
  get.mockResolvedValueOnce({success:false}).mockResolvedValueOnce(reply([]))
  render(<Panel />)
  expect(screen.getByRole("status")).toHaveTextContent("Loading tools")
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load tools")
  fireEvent.click(screen.getByRole("button",{name:"Retry"}))
  expect(await screen.findByText("No tools available for this agent.")).toBeVisible()
  expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  expect(patch).not.toHaveBeenCalled()
})

it("restores the confirmed state on failure and ignores a retired site's late response", async () => {
  let finish!: (result: ReturnType<typeof reply>) => void
  patch.mockResolvedValueOnce({success:false}).mockReturnValueOnce(new Promise(resolve => {finish=resolve}))
  const view = render(<Panel />)
  fireEvent.click(await screen.findByRole("switch", {name:"Toggle Leads"}))
  expect(await card("Leads").findByRole("alert")).toHaveTextContent("Could not confirm")
  expect(toggle("Leads")).not.toBeChecked()
  fireEvent.click(toggle("Leads"))
  expect(patch.mock.calls[1]).toEqual(patch.mock.calls[0])
  view.rerender(<Panel siteId="other" />)
  expect(await screen.findByRole("switch", {name:"Toggle Leads"})).not.toBeChecked()
  expect(get).toHaveBeenLastCalledWith("/api/agents/agent/tools?site_id=other", expect.anything())
  await act(async () => finish(reply([{...leads,active:true}])))
  expect(toggle("Leads")).not.toBeChecked()
})