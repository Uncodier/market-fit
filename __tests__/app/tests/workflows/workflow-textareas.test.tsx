import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { InstanceNode } from "@/app/types/instance-nodes"
import { WorkflowStepBody } from "@/app/components/workflows/workflow-step-body"
import { WorkflowTriggerBody } from "@/app/components/workflows/workflow-trigger-body"

jest.mock("@/app/components/workflows/workflow-search-select", () => ({ WorkflowSearchSelect: () => null }))
jest.mock("@/app/components/workflows/workflow-cron-fields", () => ({ WorkflowCronFields: () => null }))
jest.mock("@/app/components/workflows/workflow-channel-message-fields", () => ({ WorkflowChannelMessageFields: () => null }))
jest.mock("@/app/components/ui/add-secret-dialog", () => ({ AddSecretDialog: () => null }))

const baseNode = {
  id: "node-1",
  instance_id: "instance-1",
  parent_node_id: null,
  original_node_id: null,
  parent_instance_log_id: null,
  type: "wf-step",
  status: "pending",
  result: {},
  site_id: "site-1",
  user_id: "user-1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  settings: { title: "Step", step: {} },
  prompt: { text: "A saved instruction" },
} satisfies InstanceNode

function setScrollHeight(textarea: HTMLTextAreaElement, height: number) {
  Object.defineProperty(textarea, "scrollHeight", { configurable: true, value: height })
}

describe("workflow textareas", () => {
  it("links a visible account from Task above Secrets without enabling a sandbox or granting use", async () => {
    const id = "00000000-0000-4000-8000-000000000101"
    const original = global.fetch
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [{
      id, display_name: "Sales inbox", toolkit_slug: "gmail", can_use: false,
      provider_status: "ACTIVE", enabled: true, revocation_pending: false, verified_at: null, revision: 1,
    }] }) })
    try {
      const onChange = jest.fn().mockResolvedValue(undefined)
      const view = render(<WorkflowStepBody node={baseNode} onChange={onChange} />)
      const secrets = screen.getByText("Secrets")
      const selectConnector = screen.getByRole("button", { name: "Select connector" })
      expect(secrets).toBeVisible()
      expect(selectConnector.compareDocumentPosition(secrets) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(global.fetch).not.toHaveBeenCalled()
      fireEvent.click(selectConnector)
      const popup = within(screen.getByRole("dialog", { name: "Connector selection" }))
      expect(popup.getByRole("link", { name: "Add New Connector" })).toHaveAttribute("href", "/connectors")
      const account = await popup.findByRole("radio", { name: /Sales inbox.*00000101/i })
      expect(account.closest("label")?.querySelector("img")).toHaveAttribute("src", "https://logos.composio.dev/api/gmail")
      const filter = popup.getByRole("textbox", { name: "Filter connectors" })
      fireEvent.change(filter, { target: { value: "no match" } })
      expect(popup.queryByRole("radio")).toBeNull()
      fireEvent.change(filter, { target: { value: "gmail" } })
      fireEvent.click(popup.getByRole("radio", { name: /Sales inbox/i }))
      expect(onChange).toHaveBeenCalledWith(baseNode.id, { task_connector_id: id })
      const savedNode = { ...baseNode, task_connector_id: id }
      view.rerender(<WorkflowStepBody node={savedNode} onChange={onChange} />)
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Connector selection" })).toBeNull())
      expect(screen.getByText("Sales inbox")).toBeVisible()
      expect(screen.getByText("gmail · Account …00000101")).toBeVisible()

      view.unmount()
      render(<WorkflowStepBody node={savedNode} onChange={onChange} />)
      expect(await screen.findByText("Sales inbox")).toBeVisible()
      expect(screen.queryByRole("dialog", { name: "Connector selection" })).toBeNull()
      expect(screen.queryByRole("button", { name: "Choose catalog action" })).toBeNull()
      const details = screen.getByText("Manage scheduled access").parentElement as HTMLDetailsElement
      details.open = true
      expect(await screen.findByRole("button", { name: "Choose catalog action" })).toBeVisible()
      fireEvent.click(screen.getByRole("button", { name: "Environment" }))
      expect(screen.queryByText("Connector")).toBeNull()
      expect(screen.queryByText("Secrets")).toBeNull()
    } finally { global.fetch = original }
  })
  it("expands a step's saved instructions and live input without internal scrolling", () => {
    const onChange = jest.fn().mockResolvedValue(undefined)
    const { unmount } = render(<WorkflowStepBody node={baseNode} onChange={onChange} />)
    const textarea = screen.getByPlaceholderText("Describe what this step should accomplish.") as HTMLTextAreaElement
    expect(textarea).toHaveValue("A saved instruction")
    expect(textarea).not.toHaveClass("max-h-[160px]")
    setScrollHeight(textarea, 280)
    fireEvent.input(textarea, { target: { value: "A long instruction" } })
    expect(textarea.style.height).toBe("280px")
    expect(textarea.style.overflowY).toBe("hidden")
    fireEvent.blur(textarea)
    expect(onChange).toHaveBeenCalledWith("node-1", expect.objectContaining({ prompt: { text: "A long instruction" } }))
    unmount()
  })

  it("grows the other step textareas as their tabs change", () => {
    const { unmount } = render(<WorkflowStepBody node={baseNode} onChange={jest.fn().mockResolvedValue(undefined)} />)
    for (const [tab, placeholder] of [
      ["Output", "Expected output"],
      ["Validation", "How this step is considered done (one per line)"],
      ["Environment", "If this step fails, try this instead of the original Task (used only on retry)."],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: tab }))
      const textarea = screen.getByPlaceholderText(placeholder) as HTMLTextAreaElement
      expect(textarea.className).not.toMatch(/max-h-/)
      setScrollHeight(textarea, 230)
      fireEvent.input(textarea, { target: { value: "Content with multiple lines" } })
      expect(textarea.style.height).toBe("230px")
    }
    unmount()
  })

  it("expands a trigger description and its sample message", () => {
    const { unmount } = render(
      <WorkflowTriggerBody
        node={baseNode}
        trigger={{ kind: "channel_message", description: "Saved description" }}
        enabled={false}
        hasExecutableStep
        onKindsChange={jest.fn()}
        onPersist={jest.fn().mockResolvedValue(undefined)}
      />,
    )
    const description = screen.getByPlaceholderText("Description...") as HTMLTextAreaElement
    expect(description).toHaveValue("Saved description")
    setScrollHeight(description, 245)
    fireEvent.input(description, { target: { value: "Long description" } })
    expect(description.style.height).toBe("245px")

    const sample = screen.getByLabelText("Sample customer message (test only)") as HTMLTextAreaElement
    setScrollHeight(sample, 310)
    fireEvent.input(sample, { target: { value: "Long sample" } })
    expect(sample.style.height).toBe("310px")
    unmount()
  })
})