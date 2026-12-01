import React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { useRouter } from "next/navigation"
import ContentDetailPage from "@/app/content/[id]/content-item-client"
import { useContentItemController } from "@/app/content/[id]/hooks/use-content-item-controller"
import { ContentRightPanel } from "@/app/content/[id]/components/ContentRightPanel"

jest.mock("@/app/content/[id]/hooks/use-content-item-controller", () => ({ useContentItemController: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/assets/actions", () => ({ createAsset: jest.fn() }))
jest.mock("@/app/components/upload-asset-dialog", () => ({ UploadAssetDialog: () => null }))
jest.mock("@tiptap/react", () => ({ EditorContent: () => <div>Editor loaded</div> }))
jest.mock("@/app/content/[id]/components/ContentAssetsGrid", () => ({ ContentAssetsGrid: () => null }))
jest.mock("@/app/content/get-content-deletion-preview", () => ({ getContentDeletionPreview: jest.fn() }))
jest.mock("@/app/content/[id]/components/ContentPublishDialog", () => ({ ContentPublishDialog: () => null }))
jest.mock("@/app/content/[id]/components/ContentAiPanel", () => ({ ContentAiPanel: () => null }))
jest.mock("@/app/content/[id]/components/ContentDetailsPanel", () => ({ ContentDetailsPanel: () => null }))
jest.mock("@/app/content/components/ContentPerformancePanel", () => ({ ContentPerformancePanel: () => null }))

const controller = jest.mocked(useContentItemController)
const loadContent = jest.fn()
const push = jest.fn()

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(React, "use").mockReturnValue({ id: "one" })
  jest.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>)
})
afterEach(() => jest.restoreAllMocks())

function setController(values: Record<string, unknown>) {
  controller.mockReturnValue({ isLoading: false, content: null, loadError: null, loadContent, ...values } as unknown as ReturnType<typeof useContentItemController>)
}

it("renders the error state instead of crashing and supports explicit retry/back", () => {
  setController({ loadError: "Unable to load this content. Check your connection and try again." })
  render(<ContentDetailPage params={Promise.resolve({ id: "one" })} />)
  expect(screen.getByRole("alert")).toHaveTextContent("Content unavailable")
  expect(screen.queryByText("Editor loaded")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(loadContent).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole("button", { name: "Back to Content" }))
  expect(push).toHaveBeenCalledWith("/content")
})

it.each([null, { id: "previous-id" }])("blocks missing or stale content even without a load error", content => {
  setController({ content })
  render(<ContentDetailPage params={Promise.resolve({ id: "one" })} />)
  expect(screen.getByRole("alert")).toHaveTextContent("Content not found")
  expect(screen.queryByText("Editor loaded")).not.toBeInTheDocument()
})

it("renders the editor normally for the current content", () => {
  setController({ content: { id: "one", title: "Test", tags: [] }, activeTab: "copy", hasUnsavedChanges: () => false })
  render(<ContentDetailPage params={Promise.resolve({ id: "one" })} />)
  expect(screen.getByText("Editor loaded")).toBeInTheDocument()
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("shows a single-pane loading state and lets users open and close content information after loading", () => {
  const params = Promise.resolve({ id: "one" })
  const panel = { name: "Content information" }
  setController({ isLoading: true })
  const { rerender } = render(<ContentDetailPage params={params} />)

  expect(screen.getByRole("status", { name: "Loading content" })).toBeInTheDocument()
  expect(screen.queryByRole("complementary", panel)).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Show content information" })).not.toBeInTheDocument()

  setController({
    content: { id: "one", title: "Test", tags: [] },
    editor: {
      isActive: () => false,
      getAttributes: () => ({}),
      can: () => ({ undo: () => false, redo: () => false }),
    },
    activeTab: "copy",
    hasUnsavedChanges: () => false,
  })
  rerender(<ContentDetailPage params={params} />)

  const toggle = screen.getByRole("button", { name: "Show content information", expanded: false })
  expect(screen.queryByRole("complementary", panel)).not.toBeInTheDocument()
  fireEvent.click(toggle)
  expect(toggle).toHaveAccessibleName("Hide content information")
  expect(toggle).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByRole("complementary", panel)).toBeInTheDocument()
  expect(screen.getByRole("tab", { name: "AI Assistant" })).toBeInTheDocument()
  expect(screen.getByRole("tab", { name: "Details" })).toBeInTheDocument()
  expect(screen.getByRole("tab", { name: "Performance" })).toBeInTheDocument()

  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute("aria-expanded", "false")
  expect(screen.queryByRole("complementary", panel)).not.toBeInTheDocument()
  expect(screen.getByText("Editor loaded")).toBeInTheDocument()
})

it("makes the right panel safe when called with null content", () => {
  const { container } = render(<ContentRightPanel {...{ content: null } as React.ComponentProps<typeof ContentRightPanel>} />)
  expect(container).toBeEmptyDOMElement()
})