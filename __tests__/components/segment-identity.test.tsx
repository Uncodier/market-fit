import React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SegmentIdentityHeader } from "@/app/segments/[id]/components/SegmentIdentity"
import { SegmentAboutPanel } from "@/app/segments/[id]/components/SegmentAboutPanel"
import SegmentAnalysisTab from "@/app/segments/[id]/components/SegmentAnalysisTab"
import SegmentICPTab from "@/app/segments/[id]/components/SegmentICPTab"
import { updateSegment } from "@/app/segments/actions"
import type { Segment } from "@/app/segments/[id]/types"

jest.mock("@/app/segments/actions", () => ({ updateSegment: jest.fn() }))
jest.mock("@/app/components/documents/document-list", () => ({ EntityAvatar: () => null }))
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => null }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: null }) }))
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }))

const segment: Segment = {
  id: "segment-1", name: "Buyers", description: "Returning customers", audience: "b2c",
  size: "120", language: "en", created_at: "2026-01-01", is_active: true, url: null,
  topics: null, estimated_value: null, engagement: null, analysis: null, icp: {},
}

it("keeps filters out of the header and saves only the edited name", async () => {
  const props = { segment, onRename: jest.fn() }
  render(<SegmentIdentityHeader {...props} />)
  expect(screen.queryByRole("combobox")).toBeNull()
  expect(screen.queryByText("Edit segment")).toBeNull()
  jest.mocked(updateSegment).mockResolvedValueOnce({ segment: { ...segment, name: "Members" } })
  fireEvent.click(screen.getByText(segment.name))
  const input = screen.getByLabelText("Segment name")
  fireEvent.change(input, { target: { value: "Members" } })
  fireEvent.keyDown(input, { key: "Enter" })
  await waitFor(() => expect(props.onRename).toHaveBeenCalledWith("Members"))
  expect(updateSegment).toHaveBeenCalledWith({ segmentId: segment.id, data: { name: "Members" } })
})

it("shows the saved audience size and tracking state", () => {
  const { rerender } = render(<SegmentAboutPanel segment={segment} onUpdate={jest.fn()} />)
  expect(screen.getByText("120")).toBeTruthy()
  expect(screen.getByText("Included in marketing cycles")).toBeTruthy()
  rerender(<SegmentAboutPanel segment={{ ...segment, is_active: false }} onUpdate={jest.fn()} />)
  expect(screen.getByText("Paused")).toBeTruthy()
})

it("keeps save and cancel beside the input and discards a cancelled edit", () => {
  const onUpdate = jest.fn()
  render(<SegmentAboutPanel segment={segment} onUpdate={onUpdate} />)
  fireEvent.click(screen.getByText(segment.name))
  const input = screen.getByLabelText("Name")
  const save = screen.getByLabelText("Save name")
  const cancel = screen.getByLabelText("Cancel name edit")
  expect(save.parentElement).toBe(cancel.parentElement)
  expect(save.parentElement?.contains(input)).toBe(true)
  expect(save.parentElement?.classList.contains("flex-wrap")).toBe(false)
  fireEvent.change(input, { target: { value: "Draft" } })
  fireEvent.click(cancel)
  expect(screen.getByText(segment.name)).toBeTruthy()
  expect(onUpdate).not.toHaveBeenCalled()
})

it("validates and saves the estimated size without overwriting other fields", async () => {
  const onUpdate = jest.fn()
  render(<SegmentAboutPanel segment={segment} onUpdate={onUpdate} />)
  fireEvent.click(screen.getByText("120"))
  const input = screen.getByLabelText("Estimated size")
  fireEvent.change(input, { target: { value: "-2" } })
  expect(screen.getByRole("alert").textContent).toContain("non-negative")
  jest.mocked(updateSegment).mockResolvedValueOnce({ segment: { ...segment, size: "250" } })
  fireEvent.change(input, { target: { value: "250" } })
  fireEvent.click(screen.getByLabelText("Save estimated size"))
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ size: "250" }))
  expect(updateSegment).toHaveBeenLastCalledWith({ segmentId: segment.id, data: { size: "250" } })
})

it("limits audience targeting to the selected platform", () => {
  const analysis = [{ data: { adPlatforms: { googleAds: { interests: ["Cooking"] } } } }]
  const props = { segment: { ...segment, analysis }, onPlatformChange: jest.fn() }
  const { rerender } = render(<SegmentAnalysisTab {...props} selectedAdPlatform="googleAds" />)
  expect(screen.getByRole("combobox", { name: "Ad Platform" })).toBeTruthy()
  expect(screen.getByText("Cooking")).toBeTruthy()
  rerender(<SegmentAnalysisTab {...props} selectedAdPlatform="tiktokAds" />)
  expect(screen.queryByText("Cooking")).toBeNull()
  expect(screen.getByText("No targeting data")).toBeTruthy()
})

it("defaults to a populated ICP section and never fills missing sections with examples", () => {
  const icp = { profile: { professionalContext: { industries: ["Education"] } } }
  const props = { segment: { ...segment, icp }, onSectionChange: jest.fn() }
  const { rerender } = render(<SegmentICPTab {...props} activeSection="" />)
  expect(screen.getByText("Education")).toBeTruthy()
  rerender(<SegmentICPTab {...props} activeSection="demographics" />)
  expect(screen.getByText("No demographics data")).toBeTruthy()
})