import "@testing-library/jest-dom"
import { useState } from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { ContentKanban } from "@/app/content/components/ContentKanban"
import { ContentTable } from "@/app/content/components/ContentTable"
import { updateContent, type ContentItem } from "@/app/content/actions"

jest.mock("@/app/content/actions", () => ({ updateContent: jest.fn(() => Promise.resolve({ error: null })) }))

const segments = [{ id: "s1", name: "Partners" }, { id: "s2", name: "Customers" }]
const campaigns = [{ id: "c1", title: "Winter" }, { id: "c2", title: "Autumn" }]
const items: ContentItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `item-${i}`, title: `Article ${i}`, description: null, type: i % 2 ? "video" : "blog_post",
  status: i % 2 ? "draft" : "published", segment_id: i === 0 ? "unresolved" : i % 2 ? "s1" : "s2",
  campaign_id: i % 2 ? "c2" : "c1", performance_rating: null, site_id: "site", author_id: "author",
  user_id: "user", instructions: null, text: null, content: null, tags: null, created_at: "2026-01-01",
  updated_at: "2026-01-01", published_at: null, word_count: null, estimated_reading_time: null, seo_score: null,
}))
const scrollIntoView = HTMLElement.prototype.scrollIntoView
beforeAll(() => { HTMLElement.prototype.scrollIntoView = jest.fn() })
afterAll(() => { HTMLElement.prototype.scrollIntoView = scrollIntoView })
beforeEach(() => { jest.clearAllMocks() })

function selectGrouping(label: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Group by" }), { key: "Enter" })
  fireEvent.click(screen.getByRole("option", { name: label }))
}

it('makes segment columns movable for an editor but not a viewer; regrouping never publishes', () => {
  const save = jest.fn(), publish = jest.fn(), status = jest.fn()
  const board = (readOnly: boolean) => <LocalizationProvider preferredLocale="en"><ContentKanban contentItems={items}
    {...{ segments, campaigns, readOnly }} onGroupMove={save} onContentClick={jest.fn()} onUpdateContentStatus={status} onPublish={publish} /></LocalizationProvider>
  const { container, rerender } = render(board(false))
  selectGrouping('Segment')
  expect(container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')).toHaveLength(items.length)
  rerender(board(true))
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  expect(save).not.toHaveBeenCalled()
  expect(status).not.toHaveBeenCalled()
  expect(publish).not.toHaveBeenCalled()
})

it("preserves ratings and detail order on alternate boards and confines status drops to the native board", () => {
  const onContentClick = jest.fn(), onRatingChange = jest.fn(), onUpdateContentStatus = jest.fn(), onPublish = jest.fn()
  const board = (contentItems: ContentItem[]) => <LocalizationProvider preferredLocale="en">
    <ContentKanban trends={<h3>Trends</h3>} {...{ contentItems, segments, campaigns, onContentClick, onRatingChange, onUpdateContentStatus, onPublish }} />
  </LocalizationProvider>
  const { container, rerender } = render(board(items))
  expect(container.querySelectorAll("[data-rfd-droppable-id]")).toHaveLength(5)
  selectGrouping("Segment")
  expect(container.querySelector("[data-rfd-drag-handle-draggable-id]")).toBeNull()
  const customers = within(screen.getByRole("region", { name: "Customers" }))
  expect(screen.getByRole("heading", { name: "Trends" })).toBeVisible()
  expect(customers.getByText("Article 2")).toBeVisible()
  expect(within(screen.getByRole("region", { name: "Not set" })).getByText("Article 0")).toBeVisible()
  expect(screen.queryByText("unresolved")).not.toBeInTheDocument()
  fireEvent.click(customers.getAllByRole("button", { name: "Rate 4 out of 5" })[0])
  expect(onRatingChange).toHaveBeenCalledWith("item-2", 4)
  expect(updateContent).toHaveBeenCalledWith(expect.objectContaining({ contentId: "item-2", performance_rating: 4 }))
  expect(onContentClick).not.toHaveBeenCalled()
  fireEvent.click(customers.getByText("Article 2"))
  expect(onContentClick.mock.calls[0][1].map((row: ContentItem) => row.id)).toEqual([2, 4, 6, 1, 3, 5, 7, 0].map(i => `item-${i}`))
  expect(onUpdateContentStatus).not.toHaveBeenCalled()
  expect(onPublish).not.toHaveBeenCalled()
  selectGrouping("Status")
  expect(screen.getByRole("heading", { name: "Published" })).toBeVisible()
  expect(container.querySelectorAll("[data-rfd-drag-handle-draggable-id]")).toHaveLength(items.length)
  rerender(board(items.slice(0, 1)))
  expect(screen.queryByRole("combobox", { name: "Group by" })).toBeNull()
})

it("paginates grouped table rows in detail-navigation order while keeping each row's status and rating action", () => {
  const onContentClick = jest.fn(), onRatingChange = jest.fn()
  function Table() {
    const [page, setPage] = useState(1)
    return <ContentTable contentItems={items} {...{ segments, campaigns, onContentClick, onRatingChange }}
      currentPage={page} itemsPerPage={5} onPageChange={setPage} onItemsPerPageChange={jest.fn()} />
  }
  render(<LocalizationProvider preferredLocale="en"><Table /></LocalizationProvider>)
  const bodyRows = () => Array.from(screen.getByRole("table").querySelectorAll("tbody tr"))
  const titles = () => bodyRows().flatMap(row => row.textContent?.match(/Article \d+/g) || [])
  expect(titles()).toEqual([1, 3, 5, 7, 0].map(i => `Article ${i}`))
  selectGrouping("Content Type")
  expect(titles()).toEqual([0, 2, 4, 6, 1].map(i => `Article ${i}`))
  fireEvent.click(screen.getByRole("button", { name: "2" }))
  const group = screen.getByRole("table").querySelector("tbody")!
  expect(group.querySelector('th[scope="rowgroup"]')).toHaveTextContent("Video4")
  expect(titles()).toEqual([3, 5, 7].map(i => `Article ${i}`))
  const row = within(screen.getByText("Article 3").closest("tr")!)
  expect(row.getByText("Draft")).toBeVisible()
  fireEvent.click(row.getByRole("button", { name: "Rate 3 out of 5" }))
  expect(onRatingChange).toHaveBeenCalledWith("item-3", 3)
  expect(updateContent).toHaveBeenCalledWith(expect.objectContaining({ contentId: "item-3", performance_rating: 3 }))
  expect(onContentClick).not.toHaveBeenCalled()
  fireEvent.click(row.getByText("Article 3"))
  expect(onContentClick).toHaveBeenCalledWith(items[3], [0, 2, 4, 6, 1, 3, 5, 7].map(i => items[i]))
  selectGrouping("Campaign")
  expect(screen.getByRole("button", { name: "1" })).toHaveAttribute("aria-current", "page")
  expect(screen.getByRole("table").querySelector("tbody th")).toHaveTextContent("Autumn")
})